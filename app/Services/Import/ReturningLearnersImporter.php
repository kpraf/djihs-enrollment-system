<?php

namespace App\Services\Import;

use App\Enums\EnrollmentStatus;
use App\Enums\GradeLevel;
use App\Enums\LearnerType;
use App\Models\Enrollment;
use App\Models\SchoolYear;
use App\Models\Student;
use App\Models\User;
use App\Services\Audit\AuditBuffer;
use App\Services\Enrollment\DuplicateFinder;
use App\Services\Enrollment\NextGrade;
use App\Services\Sections\SeatMap;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use PhpOffice\PhpSpreadsheet\Cell\StringValueBinder;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Reader\Csv as CsvReader;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;

/**
 * Enrolls learners who were here last school year from a short list: their
 * LRN and, only when it differs from the usual, the grade, strand or type of
 * learner. Everything else comes from their record. Grade 7 moves to 8, …,
 * and Grade 11 to 12 in the same strand, as on the enrollment form.
 */
class ReturningLearnersImporter
{
    public const SHEET_NAME = 'RETURNING_LEARNERS';

    /** Column => header, as in the template. */
    public const HEADERS = [
        'lrn' => 'LRN',
        'last_name' => 'LAST NAME (to check the LRN)',
        'first_name' => 'FIRST NAME (to check the LRN)',
        'grade' => 'GRADE LEVEL TO ENROLL (blank = next grade)',
        'strand' => 'STRAND (blank = same as last year)',
        'learner_type' => 'TYPE OF LEARNER (blank = Old Student)',
        'contact' => 'NEW CONTACT NO. (blank = keep)',
        'remarks' => 'REMARKS',
    ];

    public function __construct(private EncodingSheetImporter $cells, private DuplicateFinder $duplicates) {}

    /** Whether a file is this template rather than the full encoding sheet. */
    public static function matches(string $path): bool
    {
        if (strtolower(pathinfo($path, PATHINFO_EXTENSION)) === 'csv') {
            $first = (string) fgets(fopen($path, 'r'));

            return str_contains(strtoupper($first), 'GRADE LEVEL TO ENROLL (BLANK');
        }
        $reader = IOFactory::createReader(IOFactory::READER_XLSX);

        return in_array(self::SHEET_NAME, $reader->listWorksheetNames($path), true);
    }

    public function import(string $path, SchoolYear $year, ?User $actor = null, bool $dryRun = false): ImportResult
    {
        $result = new ImportResult($dryRun);
        $sheet = $this->openSheet($path);
        $columns = $this->locateColumns($sheet);
        $lastRow = $sheet->getHighestDataRow();

        DB::beginTransaction();
        try {
            $seats = new SeatMap($year->id);
            $work = function () use ($sheet, $columns, $lastRow, $year, $actor, $result, $seats) {
                for ($row = 2; $row <= $lastRow; $row++) {
                    $v = array_map(fn (string $col) => $sheet->getCell($col.$row)->getValue(), $columns);
                    if (trim(implode('', array_map('strval', $v))) === '') {
                        continue;
                    }
                    $result->rowsRead++;
                    $this->importRow($row, $v, $year, $actor, $result, $seats);
                }
            };
            $dryRun ? AuditBuffer::skipped($work) : AuditBuffer::batched($work);
            $dryRun ? DB::rollBack() : DB::commit();
        } catch (\Throwable $e) {
            DB::rollBack();
            throw $e;
        }

        return $result;
    }

    /**
     * @param  array<string, mixed>  $v
     */
    private function importRow(int $row, array $v, SchoolYear $year, ?User $actor, ImportResult $result, SeatMap $seats): void
    {
        $lrn = preg_replace('/\D/', '', (string) $v['lrn']);
        if (strlen($lrn) !== 12) {
            $result->skip($row, 'The LRN must be 12 digits.');

            return;
        }

        $student = Student::where('lrn', $lrn)->first();
        if ($student === null) {
            $result->skip($row, "No learner with LRN {$lrn} is on record. Enroll them with the New Learners template or the form.");

            return;
        }

        $lastName = mb_strtoupper(trim((string) $v['last_name']));
        $firstName = mb_strtoupper(trim((string) $v['first_name']));
        if ($lastName !== '' && ! $this->duplicates->isSamePerson($student, $lastName, $firstName ?: $student->first_name, null)) {
            $result->skip($row, "LRN {$lrn} belongs to {$student->full_name}, not {$lastName}, {$firstName}. Check the LRN.");

            return;
        }

        if ($existing = $this->duplicates->enrollmentFor($student, $year)) {
            $result->skip($row, "{$student->full_name} is already enrolled this school year: ".DuplicateFinder::describe($existing).'.');

            return;
        }

        $previous = NextGrade::for($student, $year);
        $typed = trim((string) $v['learner_type']);
        $type = $typed === '' ? LearnerType::tryFrom($previous['learner_type'] ?? '') ?? LearnerType::OldStudent : $this->cells->learnerType($typed);
        if ($type === null) {
            $result->skip($row, "Unrecognised type of learner \"{$typed}\".");

            return;
        }

        // A repeater stays in last year's grade and strand.
        $repeating = $type === LearnerType::Repeater && $previous;
        $grade = trim((string) $v['grade']) !== ''
            ? $this->cells->grade($v['grade'])
            : GradeLevel::tryFrom((int) ($repeating ? $previous['grade_level'] : ($previous['next_grade'] ?? 0)));
        if ($grade === null) {
            $result->skip($row, trim((string) $v['grade']) !== ''
                ? "Unrecognised grade level \"{$v['grade']}\"."
                : ($previous ? "{$student->full_name}: {$previous['note']} Type the grade to enroll." : "{$student->full_name} has no earlier enrollment here. Type the grade to enroll."));

            return;
        }

        $strandId = null;
        if ($grade->isSeniorHigh()) {
            $strandId = trim((string) $v['strand']) !== ''
                ? $this->cells->strand((string) $v['strand'])?->id
                : ($repeating ? $previous['strand_id'] : ($grade->value === ($previous['next_grade'] ?? null) ? $previous['next_strand_id'] : null));
            if ($strandId === null) {
                $result->skip($row, trim((string) $v['strand']) !== ''
                    ? "Unrecognised strand \"{$v['strand']}\"."
                    : "{$student->full_name} is enrolling in Grade {$grade->value}. Type the strand.");

                return;
            }
        } elseif (trim((string) $v['strand']) !== '') {
            $result->warn($row, "Grade {$grade->value} has no strand. Strand left blank.");
        }

        if (trim((string) $v['contact']) !== '') {
            $student->update(['contact_number' => $this->cells->contact($v['contact'], $row, $result)]);
            $result->studentsUpdated++;
        }

        $enrollment = new Enrollment([
            'student_id' => $student->id,
            'school_year_id' => $year->id,
            'grade_level' => $grade,
            'strand_id' => $strandId,
            'learner_type' => $type,
            'is_irregular' => $type->defaultIrregular(),
            'status' => EnrollmentStatus::Enrolled,
            'encoded_on' => now()->toDateString(),
            'encoded_by' => $actor?->id,
            'remarks' => trim((string) $v['remarks']) ?: null,
        ]);
        $seats->seat($enrollment) ? $result->placed++ : $result->unplaced++;
        $enrollment->save();
        $result->enrollmentsCreated++;
    }

    private function openSheet(string $path): Worksheet
    {
        $reader = IOFactory::createReader(strtolower(pathinfo($path, PATHINFO_EXTENSION)) === 'csv' ? IOFactory::READER_CSV : IOFactory::READER_XLSX);
        $reader->setReadDataOnly(true);
        if ($reader instanceof CsvReader) {
            $reader->setInputEncoding(CsvReader::GUESS_ENCODING);
            $reader->setValueBinder(new StringValueBinder);

            return $reader->load($path)->getActiveSheet();
        }

        return $reader->load($path)->getSheetByName(self::SHEET_NAME)
            ?? throw new InvalidArgumentException('The workbook has no '.self::SHEET_NAME.' sheet.');
    }

    /**
     * Columns by header text, so they can be moved around.
     *
     * @return array<string, string> field => column letter
     */
    private function locateColumns(Worksheet $sheet): array
    {
        $found = [];
        foreach ($sheet->getRowIterator(1, 1)->current()->getCellIterator('A', $sheet->getHighestDataColumn(1)) as $cell) {
            $text = strtoupper(trim((string) $cell->getValue()));
            foreach (self::HEADERS as $field => $header) {
                $key = strtoupper(strtok($header, '('));
                if (! isset($found[$field]) && trim($key) !== '' && str_starts_with($text, trim($key))) {
                    $found[$field] = $cell->getColumn();
                    break;
                }
            }
        }
        if (! isset($found['lrn'])) {
            throw new InvalidArgumentException('Could not find the LRN column in the sheet.');
        }
        foreach (array_keys(self::HEADERS) as $field) {
            $found[$field] ??= 'XFD';
        }

        return $found;
    }
}
