<?php

namespace Tests\Feature;

use App\Enums\EnrollmentStatus;
use App\Enums\LearnerType;
use App\Enums\Role;
use App\Models\Enrollment;
use App\Models\SchoolYear;
use App\Models\Section;
use App\Models\Strand;
use App\Models\Student;
use App\Models\User;
use App\Services\Import\EncodingSheetImporter;
use App\Services\Import\ReturningLearnersImporter;
use Database\Seeders\StrandSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Tests\Support\EncodingWorkbook;
use Tests\TestCase;

/**
 * The short Excel sheet for learners who were here last school year: the
 * LRN is enough, the grade moves up and the strand stays.
 */
class ReturningLearnersImportTest extends TestCase
{
    use RefreshDatabase;

    private SchoolYear $year;

    private SchoolYear $last;

    private User $registrar;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(StrandSeeder::class);
        $this->last = SchoolYear::factory()->create(['start_year' => 2025]);
        $this->year = SchoolYear::factory()->active()->create(['start_year' => 2026]);
        $this->registrar = User::factory()->role(Role::Registrar)->create();
    }

    private function wasIn(string $lrn, int $grade, ?string $strand = null, array $student = []): Student
    {
        $s = Student::factory()->create(['lrn' => $lrn, ...$student]);
        Enrollment::factory()->create([
            'student_id' => $s->id, 'school_year_id' => $this->last->id, 'grade_level' => $grade,
            'strand_id' => $strand ? Strand::where('code', $strand)->value('id') : null, 'status' => EnrollmentStatus::Enrolled,
        ]);

        return $s;
    }

    /** Fills the downloaded template with rows: [LRN, last, first, grade, strand, type, contact, remarks]. */
    private function sheet(array $rows): string
    {
        $download = $this->actingAs($this->registrar)->get('/imports/template?kind=returning')->assertOk();
        $book = IOFactory::load($download->baseResponse->getFile()->getPathname());
        $sheet = $book->getSheetByName(ReturningLearnersImporter::SHEET_NAME);
        foreach ($rows as $i => $row) {
            $sheet->fromArray([array_pad($row, 8, null)], null, 'A'.($i + 2));
        }
        $path = tempnam(sys_get_temp_dir(), 'ret').'.xlsx';
        IOFactory::createWriter($book, 'Xlsx')->save($path);

        return $path;
    }

    public function test_the_lrn_is_enough_to_enroll_a_returning_learner(): void
    {
        $g8 = Section::create(['school_year_id' => $this->year->id, 'grade_level' => 8, 'name' => 'Narra', 'capacity' => 40]);
        $this->wasIn('100000000007', 7, null, ['contact_number' => '09170000000']);
        $this->wasIn('100000000011', 11, 'ABM');
        $this->wasIn('100000000010', 10);
        $this->wasIn('100000000009', 9);

        $path = $this->sheet([
            ['100000000007', '', '', '', '', '', '0918 111 2222'],
            ['100000000011'],
            ['100000000010'],                                  // Grade 11 needs a strand
            ['100000000009', '', '', '', '', 'IRREGULAR - REPEATER'],
            ['999999999999'],                                  // not on record
            ['100000000011'],                                  // twice in the file
        ]);
        $this->assertTrue(ReturningLearnersImporter::matches($path));

        $result = app(ReturningLearnersImporter::class)->import($path, $this->year, $this->registrar)->toArray();

        $this->assertSame(3, $result['enrollments_created']);
        $this->assertSame([4, 6, 7], array_column($result['skipped'], 'row'));
        $this->assertStringContainsString('Type the strand', $result['skipped'][0]['message']);
        $this->assertStringContainsString('No learner with LRN 999999999999', $result['skipped'][1]['message']);
        $this->assertStringContainsString('already enrolled this school year', $result['skipped'][2]['message']);

        $now = fn (string $lrn) => Student::where('lrn', $lrn)->first()->enrollments()->where('school_year_id', $this->year->id)->first();
        $this->assertSame(8, $now('100000000007')->grade_level->value);
        $this->assertSame($g8->id, $now('100000000007')->section_id, 'Placed first come, first served.');
        $this->assertSame('09181112222', Student::where('lrn', '100000000007')->value('contact_number'));
        $this->assertSame(12, $now('100000000011')->grade_level->value);
        $this->assertSame('ABM', $now('100000000011')->strand->code);
        $this->assertSame(9, $now('100000000009')->grade_level->value);
        $this->assertSame(LearnerType::Repeater, $now('100000000009')->learner_type);
    }

    public function test_a_wrong_lrn_is_caught_by_the_name(): void
    {
        $this->wasIn('100000000007', 7, null, ['last_name' => 'SANTOS', 'first_name' => 'ANA']);

        $result = app(ReturningLearnersImporter::class)->import($this->sheet([['100000000007', 'Reyes', 'Ben']]), $this->year)->toArray();

        $this->assertSame(0, $result['enrollments_created']);
        $this->assertStringContainsString('belongs to SANTOS, ANA', $result['skipped'][0]['message']);
    }

    public function test_the_upload_page_picks_the_right_importer(): void
    {
        Storage::fake();
        $this->wasIn('100000000007', 7);
        $file = new UploadedFile($this->sheet([['100000000007']]), 'RETURNING.xlsx', test: true);

        $this->actingAs($this->registrar)->post('/imports/preview', ['file' => $file, 'school_year_id' => $this->year->id])->assertRedirect('/imports');
        $this->assertTrue(session('import')['result']['returning']);
        $this->actingAs($this->registrar)->post('/imports', ['token' => session('import')['token']]);

        $this->assertSame(1, Enrollment::where('school_year_id', $this->year->id)->count());
        $this->actingAs($this->registrar)->get('/imports/template?kind=returning&format=csv')->assertOk()
            ->assertStreamedContent("\xEF\xBB\xBF".'LRN,"LAST NAME (to check the LRN)","FIRST NAME (to check the LRN)","GRADE LEVEL TO ENROLL (blank = next grade)","STRAND (blank = same as last year)","TYPE OF LEARNER (blank = Old Student)","NEW CONTACT NO. (blank = keep)",REMARKS'."\n");
    }

    public function test_the_full_sheet_places_learners_and_keeps_name_extensions_apart(): void
    {
        $section = Section::create(['school_year_id' => $this->year->id, 'grade_level' => 11, 'strand_id' => Strand::where('code', 'HUMSS')->value('id'), 'name' => 'Diligence', 'capacity' => 1]);
        $path = EncodingWorkbook::make()
            ->learner(['last' => 'DELA CRUZ', 'first' => 'JUAN JR.', 'lrn' => '111111111111'])
            ->learner(['last' => 'REYES III', 'first' => 'PEDRO', 'lrn' => '222222222222'])
            ->save();

        $result = app(EncodingSheetImporter::class)->import($path, $this->year, $this->registrar)->toArray();

        $this->assertSame(1, $result['placed']);
        $this->assertSame(1, $result['unplaced'], 'One seat only: the second learner waits for the Key Teacher.');
        $this->assertSame($section->id, Student::where('lrn', '111111111111')->first()->enrollments()->value('section_id'));
        $this->assertSame(['JUAN', 'JR.'], array_values(Student::where('lrn', '111111111111')->first()->only(['first_name', 'extension_name'])));
        $this->assertSame(['REYES', 'III'], array_values(Student::where('lrn', '222222222222')->first()->only(['last_name', 'extension_name'])));
    }

    public function test_the_full_sheet_keeps_who_an_earlier_learner_is(): void
    {
        $this->wasIn('111111111111', 10, null, ['last_name' => 'DELA CRUZ', 'first_name' => 'JUAN', 'middle_name' => 'SANTOS', 'extension_name' => null, 'sex' => 'male', 'birthdate' => '2010-01-01']);
        $path = EncodingWorkbook::make()->learner(['last' => 'DELA CRUZ', 'first' => 'JUAN', 'lrn' => '111111111111', 'birthdate' => '2010-01-02'])->save();

        $result = app(EncodingSheetImporter::class)->import($path, $this->year, $this->registrar)->toArray();

        $this->assertSame('2010-01-01', Student::where('lrn', '111111111111')->first()->birthdate->toDateString());
        $this->assertStringContainsString('The birth date differs from the saved record', collect($result['warnings'])->pluck('message')->join(' '));
    }
}
