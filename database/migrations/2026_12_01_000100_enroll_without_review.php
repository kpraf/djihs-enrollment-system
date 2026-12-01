<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * After the consultation with the dean (December 2026):
 * - No more approve/reject. The encoder double-checks the details before
 *   saving, and the learner is enrolled at once. Enrollments still waiting
 *   for review become enrolled; rejected ones become cancelled, keeping the
 *   reason.
 * - Only the Administrator sees the audit log by default.
 * - Correcting a learner's LRN, name, birth date or sex is its own
 *   permission, given to the Registrar.
 *
 * Saved permissions are changed too, since a role that was ever saved on
 * the Roles and Permissions page no longer follows the defaults in code.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('enrollments')->where('status', 'pending')->update(['status' => 'enrolled']);
        DB::table('enrollments')->where('status', 'rejected')->update([
            'status' => 'cancelled',
            'status_reason' => DB::raw("substr('Rejected at review: ' || coalesce(status_reason, 'no reason given'), 1, 255)"),
        ]);
        Schema::table('enrollments', function (Blueprint $table) {
            $table->string('status')->default('enrolled')->change();
        });

        DB::table('role_permissions')->where('ability', 'review-enrollments')->delete();
        DB::table('role_permissions')->where('ability', 'view-audit-log')->whereIn('role', ['registrar', 'ict_coordinator'])->delete();

        foreach (['admin', 'registrar'] as $role) {
            $saved = DB::table('role_settings')->where('role', $role)->exists();
            $has = DB::table('role_permissions')->where(['role' => $role, 'ability' => 'correct-identity'])->exists();
            if ($saved && ! $has) {
                DB::table('role_permissions')->insert(['role' => $role, 'ability' => 'correct-identity', 'created_at' => now(), 'updated_at' => now()]);
            }
        }
    }

    public function down(): void
    {
        Schema::table('enrollments', function (Blueprint $table) {
            $table->string('status')->default('pending')->change();
        });
        DB::table('role_permissions')->where('ability', 'correct-identity')->delete();
    }
};
