<?php

namespace Database\Seeders;

use App\Enums\Role;
use App\Models\Enrollment;
use App\Models\SchoolYear;
use App\Models\Section;
use App\Models\Strand;
use App\Models\Student;
use App\Models\User;
use Illuminate\Database\Seeder;
use RuntimeException;

/**
 * Known accounts for the browser test suite in tests/e2e.
 * Every account's password is "Password123".
 */
class E2ESeeder extends Seeder
{
    public const PASSWORD = 'Password123';

    public function run(): void
    {
        if (app()->isProduction()) {
            throw new RuntimeException('The end-to-end seeder must never run in production.');
        }

        $this->call(StrandSeeder::class);

        $lastYear = SchoolYear::create(['start_year' => SchoolYear::currentStartYear() - 1, 'is_active' => false]);
        SchoolYear::create(['start_year' => SchoolYear::currentStartYear(), 'is_active' => true, 'is_enrollment_open' => true, 'grade_10_completers' => 300]);

        $accounts = [
            ['admin', 'Ana', 'Admin', Role::Admin],
            ['registrar', 'Rita', 'Registrar', Role::Registrar],
            ['registrar2', 'Rosa', 'Encoder', Role::Registrar],
            ['ict', 'Ian', 'Coordinator', Role::IctCoordinator],
            ['keyteacher', 'Karen', 'Key', Role::KeyTeacher],
            ['adviser', 'Arnel', 'Adviser', Role::Adviser],
            ['subject', 'Sonia', 'Subject', Role::SubjectTeacher],
        ];

        foreach ($accounts as [$username, $first, $last, $role]) {
            User::create(['username' => $username, 'first_name' => $first, 'last_name' => $last, 'role' => $role, 'password' => self::PASSWORD, 'privacy_agreed_at' => now()]);
        }

        // A deliberately tiny section, so tests can race for the last seat.
        $year = SchoolYear::active();
        $humss = Strand::where('code', 'HUMSS')->first();
        $section = Section::create([
            'school_year_id' => $year->id, 'grade_level' => 11, 'strand_id' => $humss->id, 'name' => 'Integrity', 'capacity' => 2,
            'adviser_id' => User::where('username', 'adviser')->value('id'),
        ]);
        $section->teacherAssignments()->create(['user_id' => User::where('username', 'subject')->value('id'), 'subject_name' => 'General Mathematics', 'subject_code' => 'GENMATH']);

        // Learners from last school year who haven't enrolled yet: typing their
        // LRN fills in their details and moves them up a grade.
        foreach ([['200000000009', 'BALIK', 'NINA', 9, null], ['200000000011', 'BALIK', 'ONSE', 11, 'ABM']] as [$lrn, $lastName, $firstName, $grade, $strand]) {
            $student = Student::create([
                'lrn' => $lrn, 'last_name' => $lastName, 'first_name' => $firstName, 'birthdate' => '2010-02-03', 'sex' => 'female',
                'barangay' => 'DON JOSE', 'municipality' => 'SANTA ROSA', 'province' => 'LAGUNA', 'mother_last_name' => 'REYES', 'contact_number' => '09171234567',
            ]);
            Enrollment::create([
                'student_id' => $student->id, 'school_year_id' => $lastYear->id, 'grade_level' => $grade,
                'strand_id' => $strand ? Strand::where('code', $strand)->value('id') : null,
                'learner_type' => 'new_student', 'status' => 'enrolled', 'encoded_on' => ($lastYear->start_year).'-06-15',
            ]);
        }

        User::create(['username' => 'newhire', 'first_name' => 'Nina', 'last_name' => 'New', 'role' => Role::Adviser, 'password' => self::PASSWORD, 'must_change_password' => true, 'privacy_agreed_at' => now()]);
        // Has not accepted the confidentiality agreement yet.
        User::create(['username' => 'firstday', 'first_name' => 'Fe', 'last_name' => 'Firstday', 'role' => Role::Adviser, 'password' => self::PASSWORD]);
        User::create(['username' => 'retired', 'first_name' => 'Rey', 'last_name' => 'Retired', 'role' => Role::Adviser, 'password' => self::PASSWORD, 'is_active' => false]);
    }
}
