<?php

namespace App\Services\Sections;

use App\Enums\EnrollmentStatus;
use App\Models\Enrollment;
use App\Models\Section;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Free seats in one school year's sections, counted once and kept up to date
 * in memory, so an import of thousands of rows can place every learner first
 * come, first served without counting seats again for each row. Create it
 * inside the import's transaction: the sections stay locked until it ends,
 * so the encoding form can't take the same seats meanwhile.
 */
class SeatMap
{
    /** @var Collection<int, Section> */
    private Collection $sections;

    /** @var array<int, int> section id => free seats */
    private array $free = [];

    public function __construct(int $schoolYearId)
    {
        $this->sections = Section::where('school_year_id', $schoolYearId)->where('is_active', true)
            ->orderBy('id')->lockForUpdate()->get();
        $taken = Enrollment::whereIn('section_id', $this->sections->pluck('id'))
            ->select('section_id', DB::raw('count(*) as n'))->groupBy('section_id')->pluck('n', 'section_id');
        foreach ($this->sections as $s) {
            $this->free[$s->id] = $s->capacity - (int) ($taken[$s->id] ?? 0);
        }
    }

    /**
     * Gives the enrollment a seat if it is enrolled and has none that fits:
     * keeps a section that still matches its grade and strand, otherwise takes
     * the first one with room, or leaves it without one. Call before saving.
     * Returns whether the learner ends up in a section.
     */
    public function seat(Enrollment $e): bool
    {
        $current = $e->section_id ? $this->sections->firstWhere('id', $e->section_id) : null;
        $fits = fn (Section $s) => $s->grade_level === $e->grade_level && ($s->strand_id === null || $s->strand_id === $e->strand_id);

        if ($e->status !== EnrollmentStatus::Enrolled) {
            $this->release($e);

            return false;
        }
        if ($current && $fits($current)) {
            return true;
        }

        $this->release($e);
        $section = $this->sections->first(fn (Section $s) => $this->free[$s->id] > 0 && $fits($s));
        if ($section) {
            $e->section_id = $section->id;
            $this->free[$section->id]--;
        }

        return $section !== null;
    }

    private function release(Enrollment $e): void
    {
        if ($e->section_id && isset($this->free[$e->section_id]) && $e->getOriginal('section_id') === $e->section_id) {
            $this->free[$e->section_id]++;
        }
        $e->section_id = null;
    }
}
