<?php

namespace App\Services\Enrollment;

use App\Enums\EnrollmentStatus;
use App\Enums\GradeLevel;
use App\Enums\LearnerType;
use App\Models\Enrollment;
use App\Models\SchoolYear;
use App\Models\Student;

/**
 * What a returning learner enrolls in, worked out from their last school
 * year: Grade 7 → Grade 8, …, and the same strand from Grade 11 to 12.
 * Used by the enrollment form when an LRN is typed and by the returning
 * learners import. The encoder can still change the grade, for example for
 * a learner repeating it.
 */
class NextGrade
{
    /**
     * @return array{school_year: string, grade_level: int, strand_id: ?int, strand: ?string, status: string,
     *     next_grade: ?int, next_strand_id: ?int, learner_type: string, note: string}|null
     */
    public static function for(Student $student, SchoolYear $year): ?array
    {
        $last = Enrollment::with(['strand:id,code', 'schoolYear:id,start_year'])
            ->join('school_years', 'school_years.id', '=', 'enrollments.school_year_id')
            ->where('enrollments.student_id', $student->id)
            ->where('school_years.start_year', '<', $year->start_year)
            ->orderByDesc('school_years.start_year')
            ->select('enrollments.*')
            ->first();

        if ($last === null) {
            return null;
        }

        $grade = $last->grade_level->value;
        $where = "Grade {$grade}".($last->strand ? " {$last->strand->code}" : '')." in {$last->schoolYear->name}";

        [$next, $type, $note] = match ($last->status) {
            // Didn't finish the year: the same grade again.
            EnrollmentStatus::Dropped => [$grade, LearnerType::BalikAral, "Dropped out of {$where}, so enrolling in the same grade again."],
            EnrollmentStatus::Cancelled => [$grade, LearnerType::OldStudent, "Their enrollment in {$where} was cancelled, so enrolling in the same grade."],
            EnrollmentStatus::TransferredOut => [$grade < 12 ? $grade + 1 : null, LearnerType::OldStudent, "Transferred out after {$where}. Check their report card for the grade they finished."],
            default => [$grade < 12 ? $grade + 1 : null, LearnerType::OldStudent, "Last enrolled in {$where}."],
        };

        if ($next === null) {
            $note = "Finished {$where}. There is no higher grade here.";
        }

        return [
            'school_year' => $last->schoolYear->name,
            'grade_level' => $grade,
            'strand_id' => $last->strand_id,
            'strand' => $last->strand?->code,
            'status' => $last->status->value,
            'next_grade' => $next,
            // Grade 11 to 12 keeps the strand; Grade 10 to 11 chooses one.
            'next_strand_id' => $next !== null && GradeLevel::from($next)->isSeniorHigh() && $grade >= 11 ? $last->strand_id : null,
            'learner_type' => $type->value,
            'note' => $note,
        ];
    }
}
