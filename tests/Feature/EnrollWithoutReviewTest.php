<?php

namespace Tests\Feature;

use App\Enums\Ability;
use App\Enums\EnrollmentStatus;
use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\Enrollment;
use App\Models\RevisionRequest;
use App\Models\RolePermission;
use App\Models\RoleSetting;
use App\Models\SchoolYear;
use App\Models\Section;
use App\Models\Strand;
use App\Models\Student;
use App\Models\User;
use Database\Seeders\StrandSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Support\LearnerPayload;
use Tests\TestCase;

/**
 * What changed after the consultation with the dean (December 2026): no
 * approve/reject step, sections filled first come first served, returning
 * learners move up a grade on their own, the LRN, name, birth date and sex
 * are locked after enrollment, and only the Administrator sees the audit log.
 */
class EnrollWithoutReviewTest extends TestCase
{
    use RefreshDatabase;

    private SchoolYear $year;

    private User $registrar;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(StrandSeeder::class);
        $this->year = SchoolYear::factory()->active()->create(['start_year' => 2026]);
        $this->registrar = User::factory()->role(Role::Registrar)->create();
    }

    private function section(int $grade, string $name, int $capacity, ?string $strand = null): Section
    {
        return Section::create([
            'school_year_id' => $this->year->id, 'grade_level' => $grade, 'name' => $name, 'capacity' => $capacity,
            'strand_id' => $strand ? Strand::where('code', $strand)->value('id') : null,
        ]);
    }

    private function enroll(array $overrides = [], ?User $as = null)
    {
        return $this->actingAs($as ?? $this->registrar)->post('/enrollments', LearnerPayload::make($overrides));
    }

    private function learner(string $lrn, string $last): array
    {
        return ['lrn' => $lrn, 'last_name' => $last, 'grade_level' => 8, 'strand_id' => null];
    }

    public function test_saving_enrolls_at_once_in_the_first_section_with_a_seat(): void
    {
        $a = $this->section(8, 'Sampaguita', 1);
        $b = $this->section(8, 'Narra', 1);
        $this->section(9, 'Ilang-Ilang', 5);

        $this->enroll($this->learner('100000000001', 'ONE'))->assertSessionHas('success', 'Enrolled ONE, JUAN SANTOS in Grade 8 - Sampaguita.');
        $this->enroll($this->learner('100000000002', 'TWO'))->assertSessionHas('success', 'Enrolled TWO, JUAN SANTOS in Grade 8 - Narra.');
        $this->enroll($this->learner('100000000003', 'THREE'))
            ->assertSessionHas('success', 'Enrolled THREE, JUAN SANTOS in Grade 8. No section has a free seat yet, so the Key Teacher will place them.');

        $this->assertSame([EnrollmentStatus::Enrolled], Enrollment::pluck('status')->unique()->values()->all());
        $this->assertSame([$a->id, $b->id, null], Enrollment::orderBy('id')->pluck('section_id')->all(), 'First come, first served.');
    }

    public function test_senior_high_learners_go_to_a_section_of_their_strand(): void
    {
        $this->section(11, 'Assertive', 40, 'ABM');
        $humss = $this->section(11, 'Diligence', 40, 'HUMSS');

        $this->enroll()->assertSessionHasNoErrors();

        $this->assertSame($humss->id, Enrollment::sole()->section_id);
    }

    public function test_the_key_teacher_can_still_move_a_learner(): void
    {
        $a = $this->section(8, 'Sampaguita', 40);
        $b = $this->section(8, 'Narra', 40);
        $this->enroll($this->learner('100000000001', 'ONE'));
        $e = Enrollment::sole();
        $this->assertSame($a->id, $e->section_id);

        $this->actingAs(User::factory()->role(Role::KeyTeacher)->create())
            ->post('/section-assignments', ['section_id' => $b->id, 'enrollment_ids' => [$e->id]])->assertSessionHasNoErrors();

        $this->assertSame($b->id, $e->fresh()->section_id);
    }

    public function test_a_returning_learner_moves_up_a_grade_and_keeps_their_strand(): void
    {
        $last = SchoolYear::factory()->create(['start_year' => 2025]);
        $abm = Strand::where('code', 'ABM')->value('id');
        $cases = [
            // last year => what the lookup suggests
            ['100000000009', 9, null, EnrollmentStatus::Enrolled, 10, null, 'old_student'],
            ['100000000011', 11, $abm, EnrollmentStatus::Enrolled, 12, $abm, 'old_student'],
            ['100000000010', 10, null, EnrollmentStatus::Enrolled, 11, null, 'old_student'],
            ['100000000012', 12, $abm, EnrollmentStatus::Enrolled, null, null, 'old_student'],
            ['100000000008', 8, null, EnrollmentStatus::Dropped, 8, null, 'balik_aral'],
        ];

        foreach ($cases as [$lrn, $grade, $strand, $status, $next, $nextStrand, $type]) {
            $student = Student::factory()->create(['lrn' => $lrn]);
            Enrollment::factory()->create(['student_id' => $student->id, 'school_year_id' => $last->id, 'grade_level' => $grade, 'strand_id' => $strand, 'status' => $status]);

            $this->actingAs($this->registrar)->getJson("/students/lookup?lrn={$lrn}")->assertOk()
                ->assertJsonPath('previous.grade_level', $grade)
                ->assertJsonPath('previous.next_grade', $next)
                ->assertJsonPath('previous.next_strand_id', $nextStrand)
                ->assertJsonPath('previous.learner_type', $type)
                ->assertJsonPath('previous.school_year', '2025-2026');
        }
    }

    public function test_re_enrolling_keeps_who_the_learner_is_and_updates_the_rest(): void
    {
        $student = Student::factory()->create([
            'lrn' => '123456789012', 'last_name' => 'DELA CRUZ', 'first_name' => 'JUAN', 'middle_name' => 'SANTOS',
            'birthdate' => '2009-03-15', 'sex' => 'male', 'barangay' => 'OLD BARANGAY',
        ]);
        Enrollment::factory()->create(['student_id' => $student->id, 'school_year_id' => SchoolYear::factory()->create(['start_year' => 2025])->id, 'grade_level' => 10, 'strand_id' => null]);

        // A tampered form tries to change the sex and middle name.
        $this->enroll(['grade_level' => 11, 'learner_type' => 'old_student', 'sex' => 'female', 'middle_name' => 'REYES'])->assertSessionHasNoErrors();

        $student->refresh();
        $this->assertSame('male', $student->sex->value);
        $this->assertSame('SANTOS', $student->middle_name);
        $this->assertSame('DON JOSE', $student->barangay, 'The address is brought up to date.');
    }

    private function editPayload(Enrollment $e, array $overrides = []): array
    {
        $e = $e->fresh();

        return LearnerPayload::make(['student_version' => $e->student->lock_version, 'enrollment_version' => $e->lock_version, ...$overrides]);
    }

    public function test_only_the_registrar_corrects_the_locked_details_and_gives_a_reason(): void
    {
        $this->enroll();
        $e = Enrollment::sole();

        // ICT Coordinator may edit records, but not who the learner is.
        $ict = User::factory()->role(Role::IctCoordinator)->create();
        $this->actingAs($ict)->put("/enrollments/{$e->id}", $this->editPayload($e, ['birthdate' => '2009-03-16']))->assertSessionHasErrors('identity');
        $this->actingAs($ict)->put("/enrollments/{$e->id}", $this->editPayload($e, ['religion' => 'Iglesia ni Cristo']))->assertSessionHasNoErrors();

        $this->actingAs($this->registrar)->put("/enrollments/{$e->id}", $this->editPayload($e, ['birthdate' => '2009-03-16']))->assertSessionHasErrors('correction_reason');
        $this->assertSame('2009-03-15', $e->student->fresh()->birthdate->toDateString());

        $this->actingAs($this->registrar)
            ->put("/enrollments/{$e->id}", $this->editPayload($e, ['birthdate' => '2009-03-16', 'correction_reason' => 'From the PSA birth certificate']))
            ->assertSessionHasNoErrors();
        $this->assertSame('2009-03-16', $e->student->fresh()->birthdate->toDateString());

        $log = AuditLog::where('auditable_type', (new Student)->getMorphClass())->where('event', 'updated')->latest('id')->first();
        $this->assertStringStartsWith('2009-03-15', $log->old_values['birthdate']);
        $this->assertSame('From the PSA birth certificate', $log->new_values['correction_reason']);
    }

    public function test_advisers_cannot_request_changes_to_the_locked_details(): void
    {
        $this->enroll();
        $e = Enrollment::sole();

        $this->actingAs(User::factory()->role(Role::Adviser)->create())
            ->put("/enrollments/{$e->id}", $this->editPayload($e, ['last_name' => 'DELOS SANTOS', 'religion' => 'Iglesia ni Cristo', 'justification' => 'Parent asked']))
            ->assertSessionHas('success');

        $this->assertSame(['religion'], array_keys(RevisionRequest::sole()->changes));
    }

    public function test_a_new_grade_or_restoring_a_learner_finds_them_a_seat(): void
    {
        $g8 = $this->section(8, 'Sampaguita', 40);
        $g9 = $this->section(9, 'Narra', 40);
        $this->enroll($this->learner('100000000001', 'ONE'));
        $e = Enrollment::sole();
        $this->assertSame($g8->id, $e->section_id);

        $this->actingAs($this->registrar)->put("/enrollments/{$e->id}", $this->editPayload($e, ['grade_level' => 9] + $this->learner('100000000001', 'ONE')))->assertSessionHasNoErrors();
        $this->assertSame($g9->id, $e->fresh()->section_id);

        $this->actingAs($this->registrar)->post("/enrollments/{$e->id}/leave", ['status' => 'dropped', 'reason' => 'Moved away', 'enrollment_version' => $e->fresh()->lock_version]);
        $this->assertNull($e->fresh()->section_id);
        $this->actingAs($this->registrar)->post("/enrollments/{$e->id}/restore", ['enrollment_version' => $e->fresh()->lock_version])
            ->assertSessionHas('success', 'Enrollment restored in Grade 9 - Narra.');
        $this->assertSame($g9->id, $e->fresh()->section_id);
    }

    public function test_change_requests_replace_review_enrollments(): void
    {
        $this->actingAs($this->registrar)->get('/change-requests')->assertOk()->assertInertia(fn ($p) => $p->component('change-requests/index'));
        $this->actingAs($this->registrar)->get('/reviews')->assertRedirect('/change-requests');
        $this->actingAs(User::factory()->role(Role::Adviser)->create())->get('/change-requests')->assertForbidden();
    }

    public function test_learners_are_counted_by_barangay(): void
    {
        $place = fn (string $barangay, string $town, int $n, string $status = 'enrolled') => Enrollment::factory()->count($n)->create([
            'school_year_id' => $this->year->id, 'status' => $status,
            'student_id' => fn () => Student::factory()->create(['barangay' => $barangay, 'municipality' => $town])->id,
        ]);
        $place('Don Jose', 'Santa Rosa', 3);
        $place(' don jose ', 'SANTA ROSA', 1);
        $place('Pooc', 'Santa Rosa', 2);
        $place('Pooc', 'Biñan', 1);
        $place('Pooc', 'Santa Rosa', 4, 'cancelled');

        $this->actingAs($this->registrar)->get('/reports')->assertInertia(fn ($p) => $p->loadDeferredProps('trends', fn ($r) => $r->where('barangays', [
            ['label' => 'DON JOSE, SANTA ROSA', 'total' => 4],
            ['label' => 'POOC, SANTA ROSA', 'total' => 2],
            ['label' => 'POOC, BIÑAN', 'total' => 1],
        ])));
        $this->actingAs($this->registrar)->get('/dashboard')->assertInertia(fn ($p) => $p->loadDeferredProps('barangays', fn ($r) => $r->has('barangays', 3)));
    }

    public function test_only_the_administrator_sees_the_audit_log(): void
    {
        $this->actingAs(User::factory()->role(Role::Admin)->create())->get('/audit-log')->assertOk();
        foreach ([Role::Registrar, Role::IctCoordinator, Role::KeyTeacher, Role::Adviser, Role::SubjectTeacher] as $role) {
            $this->actingAs(User::factory()->role($role)->create())->get('/audit-log')->assertForbidden();
        }
    }

    public function test_the_update_moves_saved_permissions_and_waiting_enrollments(): void
    {
        // A school that saved its permissions and had learners waiting for review.
        foreach (['registrar', 'ict_coordinator'] as $role) {
            RoleSetting::firstOrCreate(['role' => $role], ['is_retired' => false]);
            foreach (['view-audit-log', 'review-enrollments'] as $ability) {
                DB::table('role_permissions')->insertOrIgnore(['role' => $role, 'ability' => $ability, 'created_at' => now(), 'updated_at' => now()]);
            }
        }
        $pending = Enrollment::factory()->create(['school_year_id' => $this->year->id]);
        $rejected = Enrollment::factory()->create(['school_year_id' => $this->year->id]);
        DB::table('enrollments')->where('id', $pending->id)->update(['status' => 'pending']);
        DB::table('enrollments')->where('id', $rejected->id)->update(['status' => 'rejected', 'status_reason' => 'Wrong LRN']);

        (include database_path('migrations/2026_12_01_000100_enroll_without_review.php'))->up();

        $this->assertSame(EnrollmentStatus::Enrolled, $pending->fresh()->status);
        $this->assertSame(EnrollmentStatus::Cancelled, $rejected->fresh()->status);
        $this->assertSame('Rejected at review: Wrong LRN', $rejected->fresh()->status_reason);
        $this->assertSame(0, DB::table('role_permissions')->where('ability', 'review-enrollments')->count());
        $this->assertSame(['admin'], DB::table('role_permissions')->where('ability', 'view-audit-log')->pluck('role')->all());
        $this->assertTrue(RolePermission::where(['role' => 'registrar', 'ability' => 'correct-identity'])->exists());
        $this->assertTrue(Role::Registrar->can(Ability::CorrectIdentity));
        $this->assertFalse(Role::IctCoordinator->can(Ability::CorrectIdentity));
    }
}
