<?php

namespace App\Services\Exports;

use App\Models\Strand;
use App\Services\Import\ReturningLearnersImporter;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataValidation;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Style\NumberFormat;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * A short sheet for learners who were here last school year: the LRN is
 * enough. Their details come from their record and the grade moves up by
 * itself; the other columns are only for when that isn't right.
 */
class ReturningTemplate
{
    private const ROWS = 2000;

    /** @var array<string, string> field => tip shown when a cell is selected */
    public const TIPS = [
        'lrn' => '12 digits. The learner must already be on record from an earlier school year.',
        'last_name' => 'Optional. If typed, it must match the record, so a wrong LRN is caught.',
        'first_name' => 'Optional, checked with the last name.',
        'grade' => 'Leave blank: Grade 7 goes to 8, …, Grade 11 to 12. Type it only for a different grade.',
        'strand' => 'Leave blank to keep last year\'s strand (Grade 11 to 12). Needed for learners going into Grade 11.',
        'learner_type' => 'Leave blank for Old Student. Choose REPEATER to keep them in last year\'s grade.',
        'contact' => 'Only if the guardian\'s number changed. 11 digits, e.g. 09171234567.',
        'remarks' => 'Optional notes for this enrollment.',
    ];

    public function download(): BinaryFileResponse
    {
        $book = new Spreadsheet;
        $sheet = $book->getActiveSheet()->setTitle(ReturningLearnersImporter::SHEET_NAME);
        $fields = array_keys(ReturningLearnersImporter::HEADERS);
        $letter = fn (string $field) => Coordinate::stringFromColumnIndex(array_search($field, $fields, true) + 1);
        $last = $letter(end($fields));

        foreach (ReturningLearnersImporter::HEADERS as $field => $header) {
            $sheet->setCellValue($letter($field).'1', $header);
            $sheet->getColumnDimension($letter($field))->setWidth(match ($field) {
                'lrn' => 16, 'remarks' => 30, 'learner_type' => 26, default => 22,
            });
        }
        $sheet->getStyle("A1:{$last}1")->getFont()->setBold(true);
        $sheet->getStyle("A1:{$last}1")->getAlignment()->setWrapText(true);
        $sheet->getStyle("A1:{$last}1")->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB('E9F2EB');
        $sheet->getRowDimension(1)->setRowHeight(48);
        $sheet->freezePane('A2');

        $lists = [
            'grade' => ['GRADE 7', 'GRADE 8', 'GRADE 9', 'GRADE 10', 'GRADE 11', 'GRADE 12'],
            'strand' => Strand::where('is_active', true)->orderBy('sort_order')->pluck('code')->all(),
            'learner_type' => ['REGULAR - OLD STUDENT (DJIHS)', 'REGULAR - BALIK-ARAL (DJIHS/NON-DJIHS)', 'IRREGULAR - REPEATER'],
        ];
        $lookup = $book->createSheet()->setTitle('LISTS');
        $i = 1;
        $ranges = [];
        foreach ($lists as $field => $values) {
            $col = Coordinate::stringFromColumnIndex($i++);
            foreach (array_values($values) as $r => $v) {
                $lookup->setCellValue($col.($r + 1), $v);
            }
            $ranges[$field] = "LISTS!\${$col}\$1:\${$col}\$".max(1, count($values));
        }
        $lookup->setSheetState(Worksheet::SHEETSTATE_HIDDEN);

        foreach (self::TIPS as $field => $tip) {
            $v = new DataValidation;
            if (isset($ranges[$field])) {
                $v->setType(DataValidation::TYPE_LIST)->setShowDropDown(true)->setFormula1($ranges[$field]);
            }
            $v->setAllowBlank(true)->setShowInputMessage(true)
                ->setPromptTitle(mb_substr(strtok(ReturningLearnersImporter::HEADERS[$field], '('), 0, 32))->setPrompt($tip);
            $sheet->setDataValidation($letter($field).'2:'.$letter($field).self::ROWS, $v);
        }
        // Text, so Excel never shortens an LRN or drops a phone number's 0.
        foreach (['lrn', 'contact'] as $field) {
            $sheet->getStyle($letter($field).'2:'.$letter($field).self::ROWS)->getNumberFormat()->setFormatCode(NumberFormat::FORMAT_TEXT);
        }
        $book->setActiveSheetIndex(0);

        $path = tempnam(sys_get_temp_dir(), 'ret');
        (new Xlsx($book))->save($path);

        return response()->download($path, 'RETURNING_LEARNERS_TEMPLATE.xlsx')->deleteFileAfterSend();
    }

    public function csv(): StreamedResponse
    {
        return response()->streamDownload(function () {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF");
            fputcsv($out, array_values(ReturningLearnersImporter::HEADERS));
            fclose($out);
        }, 'RETURNING_LEARNERS_TEMPLATE.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }
}
