import { CapacityBar } from '@/components/capacity-bar';
import { BarChart, DonutChart, LineChart, Meter, TableToggle } from '@/components/charts';
import { Icon } from '@/components/icon';
import { type IconName } from '@/components/icons';
import { PageHeader } from '@/components/page-header';
import { BarangayChart } from '@/components/share-table';
import { TableSkeleton, TilesSkeleton } from '@/components/skeleton';
import { StatCard } from '@/components/stat-card';
import { useCan } from '@/hooks/use-can';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { type Ability, type AuthedData, type Option } from '@/types';
import { Deferred, Head, Link, router, usePage } from '@inertiajs/react';

interface Tally {
    male: number;
    female: number;
    total: number;
    learner_types: Record<string, number>;
    indigenous: number;
    four_ps: number;
}

interface GradeSummary {
    grade_level: number;
    label: string;
    strands: (Tally & { code: string; name: string; track: string })[];
    tracks: { academic: Tally; tvl: Tally };
    total: Tally;
}

interface Monitoring {
    grades: GradeSummary[];
    total: Tally;
    cancelled: number;
    grade_10_completers: number | null;
    grade_11_retention: number | null;
    learner_types: Option[];
}

interface DailyRow {
    date: string | null;
    grades: Record<string, { male: number; female: number; total: number }>;
    male: number;
    female: number;
    total: number;
}

interface Props {
    schoolYears: { id: number; name: string; is_active: boolean }[];
    selectedYear: { id: number; name: string } | null;
    // Loaded right after the page; undefined until then.
    monitoring?: Monitoring | null;
    daily?: DailyRow[];
    barangays?: { label: string; total: number }[];
    encoding: {
        today: number;
        unplaced: number;
        recent: { id: number; name: string; grade_level: number; strand: string | null; section: string | null; encoded_on: string | null }[];
        revisions: number | null;
        transferees: number;
    } | null;
    mySections: { id: number; label: string; filled: number; capacity: number }[] | null;
    sectionOverview: { sections: number; capacity: number; assigned: number; unassigned: number; without_adviser: number; full: number } | null;
    teaching: {
        classes: number;
        learners: number;
        by_subject: { label: string; classes: number }[];
        by_grade: { label: string; classes: number }[];
    } | null;
    system: {
        users: number;
        active_users: number;
        roles: { label: string; count: number }[];
        activity_today: number;
        privacy_contact_missing: boolean;
        recent: { id: number; at: string; user: string; event: string; subject_type: string; subject: string; times: number }[];
    } | null;
}

const number = new Intl.NumberFormat('en-PH');
const shortDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' });
const dateFormat = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric', weekday: 'short' });

const quickActions: { label: string; href: string; icon: IconName; ability: Ability }[] = [
    { label: 'New Enrollment', href: '/enrollments/create', icon: 'person_add', ability: 'encode-enrollments' },
    { label: 'Change Requests', href: '/change-requests', icon: 'rate_review', ability: 'edit-enrollments' },
    { label: 'Search Students', href: '/enrollments', icon: 'search', ability: 'view-enrollments' },
    { label: 'Import Spreadsheet', href: '/imports', icon: 'upload_file', ability: 'import-enrollments' },
];

export default function Dashboard({
    schoolYears,
    selectedYear,
    monitoring,
    daily,
    barangays,
    encoding,
    mySections,
    sectionOverview,
    teaching,
    system,
}: Props) {
    const { auth } = usePage<AuthedData>().props;
    const can = useCan();
    const actions = quickActions.filter((a) => can(a.ability));

    return (
        <AppLayout>
            <Head title="Dashboard" />

            <PageHeader
                title={`Welcome, ${auth.user.first_name}!`}
                description={
                    selectedYear
                        ? `Here's an overview of the enrollment status for school year ${selectedYear.name}.`
                        : 'No school year has been set up yet.'
                }
                actions={
                    schoolYears.length > 0 && (
                        <label className="flex items-center gap-3">
                            <span className="text-sm font-medium whitespace-nowrap text-slate-700">School Year:</span>
                            <select
                                className="field-input-sm h-10 min-w-[11rem] font-medium"
                                value={selectedYear?.id ?? ''}
                                onChange={(e) => router.get('/dashboard', { school_year: e.target.value }, { preserveState: true })}
                            >
                                {schoolYears.map((y) => (
                                    <option key={y.id} value={y.id}>
                                        {y.name}
                                        {y.is_active ? ' (current)' : ''}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )
                }
            />

            {can('view-reports') && (
                <Deferred data="monitoring" fallback={<TilesSkeleton what="enrollment totals" className="mb-8 gap-6 lg:grid-cols-4" />}>
                    <MonitoringTiles monitoring={monitoring} />
                </Deferred>
            )}

            {can('view-reports') && (
                <Deferred
                    data={['monitoring', 'daily']}
                    fallback={
                        <div className="mb-8 space-y-6">
                            <TableSkeleton what="enrollment by grade" rows={6} columns={6} />
                        </div>
                    }
                >
                    <MonitoringDetails monitoring={monitoring} daily={daily ?? []} />
                </Deferred>
            )}

            {can('view-reports') && (
                <Deferred data="barangays" fallback={<TableSkeleton what="learners by barangay" rows={6} columns={2} />}>
                    <>
                        {barangays && barangays.length > 0 && (
                            <section className="panel mb-8 p-5">
                                <h2 className="mb-1 text-lg font-semibold text-slate-900">Where learners live</h2>
                                <p className="mb-4 text-sm text-slate-500">Enrolled learners by barangay. The full list is on Reports.</p>
                                <BarangayChart rows={barangays} />
                            </section>
                        )}
                    </>
                </Deferred>
            )}

            <RoleBlocks encoding={encoding} mySections={mySections} sectionOverview={sectionOverview} teaching={teaching} system={system} />

            {actions.length > 0 && (
                <section>
                    <h2 className="mb-4 text-xl font-bold tracking-tight text-slate-900">Quick Actions</h2>
                    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                        {actions.map((a) => (
                            <Link
                                key={a.href}
                                href={a.href}
                                className="panel hover:border-primary flex flex-col items-center justify-center gap-2 p-6 transition-colors hover:bg-green-50/40"
                            >
                                <Icon name={a.icon} className="text-primary" />
                                <span className="text-base font-bold text-slate-900">{a.label}</span>
                            </Link>
                        ))}
                    </div>
                </section>
            )}
        </AppLayout>
    );
}

const th = 'px-4 py-3 text-right font-medium whitespace-nowrap';
const td = 'px-4 py-3 text-right tabular-nums';

function MonitoringTiles({ monitoring }: { monitoring: Monitoring | null | undefined }) {
    if (!monitoring) return <></>;

    const t = monitoring.total;
    const returning = (t.learner_types.old_student ?? 0) + (t.learner_types.repeater ?? 0);
    const junior = monitoring.grades.filter((g) => g.grade_level <= 10).reduce((n, g) => n + g.total.total, 0);
    const senior = t.total - junior;
    const tracks = monitoring.grades.reduce((sum, g) => ({ academic: sum.academic + g.tracks.academic.total, tvl: sum.tvl + g.tracks.tvl.total }), {
        academic: 0,
        tvl: 0,
    });

    return (
        <>
            <div className="mb-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard label="Total Enrolled" value={number.format(t.total)} hint={`${t.male} male · ${t.female} female`} />
                <StatCard label="Junior High" value={number.format(junior)} hint="Grades 7 to 10" tone="indigo" />
                <StatCard label="Senior High" value={number.format(senior)} hint={`Academic ${tracks.academic} · TVL ${tracks.tvl}`} tone="indigo" />
                <StatCard label="Cancelled" value={number.format(monitoring.cancelled)} hint="Not counted as enrolled" tone="orange" />
            </div>
            {t.total > 0 && (
                <div className="mb-8 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
                    <DonutChart
                        title="Male and female"
                        parts={[
                            { label: 'Male', value: t.male },
                            { label: 'Female', value: t.female },
                        ]}
                    />
                    {tracks.academic + tracks.tvl > 0 && (
                        <DonutChart
                            title="Senior high track"
                            parts={[
                                { label: 'Academic', value: tracks.academic },
                                { label: 'TVL', value: tracks.tvl },
                            ]}
                        />
                    )}
                    <DonutChart
                        title="New and returning learners"
                        parts={[
                            { label: 'Returning', value: returning },
                            { label: 'New to the school', value: t.total - returning },
                        ]}
                    />
                </div>
            )}
        </>
    );
}

function MonitoringDetails({ monitoring, daily }: { monitoring: Monitoring | null | undefined; daily: DailyRow[] }) {
    if (!monitoring) return <></>;

    if (monitoring.grades.length === 0) {
        return <div className="panel mb-8 px-6 py-12 text-center text-slate-500">No learners have been encoded for this school year yet.</div>;
    }

    // Strands across the senior high grades, in the order they first appear.
    const withStrands = monitoring.grades.filter((g) => g.strands.length > 0);
    const strands = [...new Set(withStrands.flatMap((g) => g.strands.map((s) => s.code)))];
    const timeline = encodingTimeline(daily);
    const completers = monitoring.grade_10_completers;

    return (
        <>
            {monitoring.grade_11_retention !== null && completers ? (
                <div className="panel mb-8 p-6">
                    <Meter
                        label="Grade 10 completers who stayed for Grade 11"
                        value={Math.round(monitoring.grade_11_retention * completers)}
                        of={completers}
                        note="Counted from learners enrolled in Grade 11 as old students."
                    />
                </div>
            ) : null}

            <div className="mb-8 grid grid-cols-1 gap-6 2xl:grid-cols-2">
                <section className="panel p-6">
                    <h2 className="text-lg font-bold text-slate-900">Enrolled learners by grade level</h2>
                    <p className="mb-4 text-sm text-slate-500">Junior high (Grades 7 to 10) and senior high (Grades 11 and 12).</p>
                    <BarChart
                        values
                        height={240}
                        labels={monitoring.grades.map((g) => g.label)}
                        series={[{ label: 'Enrolled', data: monitoring.grades.map((g) => g.total.total) }]}
                        label={`Enrolled learners by grade level: ${monitoring.grades.map((g) => `${g.label} ${g.total.total}`).join(', ')}`}
                    />
                    <TableToggle label="Show the full table, like the workbook's MONITORING tab">
                        <div className="space-y-6">
                            {monitoring.grades.map((grade) => (
                                <GradeTable key={grade.grade_level} grade={grade} types={monitoring.learner_types} />
                            ))}
                        </div>
                    </TableToggle>
                </section>
                {strands.length > 0 && (
                    <section className="panel p-6">
                        <h2 className="text-lg font-bold text-slate-900">Senior high learners by strand</h2>
                        <p className="mb-4 text-sm text-slate-500">Each strand's learners in Grades 11 and 12.</p>
                        <BarChart
                            horizontal
                            values
                            labels={strands}
                            series={withStrands.map((g) => ({
                                label: g.label,
                                data: strands.map((code) => g.strands.find((s) => s.code === code)?.total ?? 0),
                            }))}
                            label={`Senior high learners by strand: ${withStrands
                                .map((g) => `${g.label}: ${g.strands.map((s) => `${s.code} ${s.total}`).join(', ')}`)
                                .join('; ')}`}
                        />
                        <TableToggle>
                            <StrandTable grades={withStrands} strands={strands} />
                        </TableToggle>
                    </section>
                )}

                {daily.length > 0 && (
                    <section className="panel p-6">
                        <h2 className="text-lg font-bold text-slate-900">Learners encoded {timeline.weekly ? 'per week' : 'per day'}</h2>
                        <p className="mb-4 text-sm text-slate-500">
                            Including ones later cancelled.
                            {timeline.weekly ? ' Enrollment ran for more than three months, so days are added up by week.' : ''}
                        </p>
                        {timeline.labels.length > 1 ? (
                            <LineChart
                                labels={timeline.labels}
                                series={[{ label: timeline.weekly ? 'Encoded that week' : 'Encoded', data: timeline.totals }]}
                                points={timeline.labels.length <= 31}
                                height={220}
                                label={`Learners encoded per ${timeline.weekly ? 'week' : 'day'}, from ${timeline.labels[0]} to ${timeline.labels[timeline.labels.length - 1]}, at most ${Math.max(...timeline.totals)}`}
                            />
                        ) : (
                            <p className="text-sm text-slate-500">The chart appears once learners are encoded on two or more days.</p>
                        )}
                        <TableToggle>
                            <DailyTable rows={daily} grades={monitoring.grades.map((g) => g.grade_level)} />
                        </TableToggle>
                    </section>
                )}
            </div>
        </>
    );
}

/**
 * Every day from the first to the last day anything was encoded, with zero
 * on days nothing was, so gaps show as gaps. Past about three months the
 * days are added up by week (weeks start on Monday) to stay readable.
 */
function encodingTimeline(daily: DailyRow[]): { labels: string[]; totals: number[]; weekly: boolean } {
    const byDate = new Map(daily.filter((d) => d.date).map((d) => [d.date as string, d.total]));
    const dates = [...byDate.keys()].sort();
    if (dates.length === 0) return { labels: [], totals: [], weekly: false };

    const day = 86_400_000;
    const start = Date.parse(dates[0] + 'T00:00:00Z');
    const end = Date.parse(dates[dates.length - 1] + 'T00:00:00Z');
    const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
    const label = (t: number) => shortDate.format(new Date(iso(t) + 'T00:00:00'));
    const weekly = (end - start) / day > 92;

    if (!weekly) {
        const labels: string[] = [];
        const totals: number[] = [];
        for (let t = start; t <= end; t += day) {
            labels.push(label(t));
            totals.push(byDate.get(iso(t)) ?? 0);
        }
        return { labels, totals, weekly };
    }

    const monday = (t: number) => t - ((new Date(t).getUTCDay() + 6) % 7) * day;
    const labels: string[] = [];
    const totals: number[] = [];
    for (let w = monday(start); w <= end; w += 7 * day) {
        let sum = 0;
        for (let t = w; t < w + 7 * day; t += day) sum += byDate.get(iso(t)) ?? 0;
        labels.push(label(w));
        totals.push(sum);
    }
    return { labels, totals, weekly };
}

function TallyCells({ tally, types }: { tally: Tally; types: Option[] }) {
    return (
        <>
            <td className={td}>{tally.male}</td>
            <td className={td}>{tally.female}</td>
            <td className={cn(td, 'font-bold text-slate-900')}>{tally.total}</td>
            {types.map((t) => (
                <td key={t.value} className={cn(td, tally.learner_types[t.value] === 0 && 'text-slate-300')}>
                    {tally.learner_types[t.value]}
                </td>
            ))}
            <td className={td}>{tally.indigenous}</td>
            <td className={td}>{tally.four_ps}</td>
        </>
    );
}

function StrandTable({ grades, strands }: { grades: GradeSummary[]; strands: string[] }) {
    return (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-sm text-slate-500">
                <thead className="table-head">
                    <tr>
                        <th className="px-4 py-3 font-medium">Strand</th>
                        {grades.map((g) => (
                            <th key={g.grade_level} className={th}>
                                {g.label}
                            </th>
                        ))}
                        <th className={th}>Total</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {strands.map((code) => {
                        const counts = grades.map((g) => g.strands.find((s) => s.code === code)?.total ?? 0);
                        return (
                            <tr key={code}>
                                <td className="px-4 py-3 font-medium text-slate-900">{code}</td>
                                {counts.map((c, i) => (
                                    <td key={grades[i].grade_level} className={td}>
                                        {c}
                                    </td>
                                ))}
                                <td className={cn(td, 'font-bold text-slate-900')}>{counts.reduce((n, c) => n + c, 0)}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

function GradeTable({ grade, types }: { grade: GradeSummary; types: Option[] }) {
    return (
        <div>
            <h3 className="mb-2 font-semibold text-slate-900">{grade.label}</h3>
            <div className="overflow-hidden rounded-lg border border-slate-200">
                <div className="relative overflow-x-auto">
                    <table className="w-full text-left text-sm text-slate-500">
                        <thead className="table-head">
                            <tr>
                                <th className="px-4 py-3 font-medium">Strand</th>
                                <th className={th}>Male</th>
                                <th className={th}>Female</th>
                                <th className={th}>Total</th>
                                {types.map((t) => (
                                    <th key={t.value} className={th}>
                                        {t.label}
                                    </th>
                                ))}
                                <th className={th} title="Indigenous Peoples">
                                    IP
                                </th>
                                <th className={th}>4Ps</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {grade.strands.map((s) => (
                                <tr key={s.code} className="hover:bg-slate-50">
                                    <td className="px-4 py-3 font-medium whitespace-nowrap text-slate-900" title={s.name}>
                                        {s.code}
                                    </td>
                                    <TallyCells tally={s} types={types} />
                                </tr>
                            ))}
                        </tbody>
                        <tfoot className="divide-y divide-slate-100 border-t border-slate-200">
                            {grade.strands.length > 0 && (
                                <>
                                    <tr className="bg-slate-50/60">
                                        <td className="px-4 py-3 whitespace-nowrap text-slate-700">Academic track</td>
                                        <TallyCells tally={grade.tracks.academic} types={types} />
                                    </tr>
                                    <tr className="bg-slate-50/60">
                                        <td className="px-4 py-3 whitespace-nowrap text-slate-700">TVL track</td>
                                        <TallyCells tally={grade.tracks.tvl} types={types} />
                                    </tr>
                                </>
                            )}
                            <tr className="bg-slate-100 font-semibold text-slate-900">
                                <td className="px-4 py-3">Total</td>
                                <TallyCells tally={grade.total} types={types} />
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>
        </div>
    );
}

function DailyTable({ rows, grades }: { rows: DailyRow[]; grades: number[] }) {
    return (
        <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="relative max-h-[28rem] overflow-auto">
                <table className="w-full text-left text-sm text-slate-500">
                    <thead className="table-head sticky top-0">
                        <tr>
                            <th className="px-4 py-3 font-medium">Date</th>
                            {grades.map((g) => (
                                <th key={g} className={th}>
                                    Grade {g}
                                </th>
                            ))}
                            <th className={th}>Male</th>
                            <th className={th}>Female</th>
                            <th className={th}>Total</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {rows.map((r) => (
                            <tr key={r.date ?? 'none'} className="hover:bg-slate-50">
                                <td className="px-4 py-3 whitespace-nowrap text-slate-900">
                                    {r.date ? (
                                        dateFormat.format(new Date(r.date + 'T00:00:00'))
                                    ) : (
                                        <span className="text-slate-500 italic">No date recorded</span>
                                    )}
                                </td>
                                {grades.map((g) => (
                                    <td key={g} className={td}>
                                        {r.grades[g]?.total ?? 0}
                                    </td>
                                ))}
                                <td className={td}>{r.male}</td>
                                <td className={td}>{r.female}</td>
                                <td className={cn(td, 'font-bold text-slate-900')}>{r.total}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

const when = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' });

function Block({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
    return (
        <section className="panel p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-xl font-bold tracking-tight text-slate-900">{title}</h2>
                {action}
            </div>
            {children}
        </section>
    );
}

function RoleBlocks({
    encoding,
    mySections,
    sectionOverview,
    teaching,
    system,
}: Pick<Props, 'encoding' | 'mySections' | 'sectionOverview' | 'teaching' | 'system'>) {
    const can = useCan();
    if (!encoding && !mySections && !sectionOverview && !teaching && !system) return null;

    return (
        <div className="mb-8 grid grid-cols-1 gap-6 xl:grid-cols-2">
            {encoding && (
                <Block
                    title="Recently Enrolled"
                    action={
                        <Link href="/enrollments" className="text-primary text-sm font-medium hover:underline">
                            View All →
                        </Link>
                    }
                >
                    <div className="mb-4 flex flex-wrap gap-6 text-sm">
                        <span>
                            <span className="text-primary text-2xl font-bold tabular-nums">{encoding.today}</span> enrolled today
                        </span>
                        <span>
                            <span className="text-2xl font-bold text-orange-500 tabular-nums">{encoding.unplaced}</span> without a section
                        </span>
                        {encoding.revisions !== null && (
                            <Link href="/change-requests" className="hover:underline">
                                <span className="text-2xl font-bold text-indigo-500 tabular-nums">{encoding.revisions}</span> change requests
                            </Link>
                        )}
                        <span>
                            <span className="text-2xl font-bold text-slate-900 tabular-nums">{encoding.transferees}</span> transferees
                        </span>
                    </div>
                    {encoding.recent.length === 0 ? (
                        <p className="text-sm text-slate-500">No one is enrolled yet this school year.</p>
                    ) : (
                        <table className="w-full text-left text-sm">
                            <thead className="table-head">
                                <tr>
                                    <th className="px-3 py-2 font-medium">Student Name</th>
                                    <th className="px-3 py-2 font-medium">Grade and Section</th>
                                    <th className="px-3 py-2 font-medium">Date</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {encoding.recent.map((r) => (
                                    <tr key={r.id}>
                                        <td className="px-3 py-2">
                                            <Link
                                                href={route('enrollments.show', r.id)}
                                                className="hover:text-primary font-medium text-slate-900 hover:underline"
                                            >
                                                {r.name}
                                            </Link>
                                        </td>
                                        <td className="px-3 py-2 text-slate-600">
                                            Grade {r.grade_level}
                                            {r.strand ? ` · ${r.strand}` : ''}
                                            {r.section ? ` · ${r.section}` : <span className="text-orange-600"> · no section yet</span>}
                                        </td>
                                        <td className="px-3 py-2 text-slate-600">{r.encoded_on}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </Block>
            )}

            {mySections && (
                <Block
                    title="My Sections"
                    action={
                        <Link href="/my-section" className="text-primary text-sm font-medium hover:underline">
                            Open →
                        </Link>
                    }
                >
                    {mySections.length === 0 ? (
                        <p className="text-sm text-slate-500">You are not the adviser of any section yet.</p>
                    ) : (
                        <ul className="space-y-3">
                            {mySections.map((s) => (
                                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3">
                                    <Link
                                        href={`/my-section?section=${s.id}`}
                                        className="hover:text-primary font-medium text-slate-900 hover:underline"
                                    >
                                        {s.label}
                                    </Link>
                                    <CapacityBar filled={s.filled} capacity={s.capacity} />
                                </li>
                            ))}
                        </ul>
                    )}
                </Block>
            )}

            {sectionOverview && (
                <Block title="Section Overview">
                    <div className="mb-5 space-y-4">
                        <Meter
                            label="Enrolled learners placed in a section"
                            value={sectionOverview.assigned}
                            of={sectionOverview.assigned + sectionOverview.unassigned}
                        />
                        <Meter
                            label={`Seats filled in ${sectionOverview.sections} ${sectionOverview.sections === 1 ? 'section' : 'sections'}`}
                            value={sectionOverview.assigned}
                            of={sectionOverview.capacity}
                        />
                    </div>
                    <h3 className="mb-2 text-sm font-semibold text-slate-700">Action Required</h3>
                    <ul className="space-y-2 text-sm">
                        {sectionOverview.unassigned > 0 && (
                            <li>
                                <Link href="/section-assignments" className="text-amber-700 hover:underline">
                                    {sectionOverview.unassigned} enrolled learners are not in a section yet
                                </Link>
                            </li>
                        )}
                        {sectionOverview.without_adviser > 0 && (
                            <li>
                                <Link href="/sections" className="text-amber-700 hover:underline">
                                    {sectionOverview.without_adviser} sections have no adviser
                                </Link>
                            </li>
                        )}
                        {sectionOverview.full > 0 && <li className="text-red-700">{sectionOverview.full} sections are full</li>}
                        {sectionOverview.unassigned + sectionOverview.without_adviser + sectionOverview.full === 0 && (
                            <li className="text-emerald-700">Nothing needs attention.</li>
                        )}
                    </ul>
                </Block>
            )}

            {teaching && (
                <Block
                    title="Teaching Overview"
                    action={
                        <Link href="/my-students" className="text-primary text-sm font-medium hover:underline">
                            My Classes →
                        </Link>
                    }
                >
                    <p className="mb-4 text-sm text-slate-600">
                        <span className="text-2xl font-bold text-slate-900 tabular-nums">{teaching.classes}</span> classes ·{' '}
                        <span className="text-2xl font-bold text-slate-900 tabular-nums">{teaching.learners}</span> learners
                    </p>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                        {[
                            ['By Subject', teaching.by_subject],
                            ['By Grade Level', teaching.by_grade],
                        ].map(([title, items]) => (
                            <div key={title as string}>
                                <h3 className="mb-2 font-semibold text-slate-700">{title as string}</h3>
                                <ul className="space-y-1">
                                    {(items as { label: string; classes: number }[]).map((i) => (
                                        <li key={i.label} className="flex justify-between gap-2">
                                            <span>{i.label}</span>
                                            <span className="tabular-nums">{i.classes}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </div>
                </Block>
            )}

            {system && (
                <Block
                    title="System"
                    action={
                        <span className="flex items-center gap-1 text-sm font-medium text-emerald-600">
                            <Icon name="check_circle" /> Online
                        </span>
                    }
                >
                    {system.privacy_contact_missing && (
                        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                            <Icon name="warning" className="mt-px text-amber-600" />
                            <p>
                                The{' '}
                                <a href={route('privacy.notice')} target="_blank" rel="noreferrer" className="font-medium underline">
                                    privacy notice
                                </a>{' '}
                                has no Data Protection Officer contact yet. Set PRIVACY_DPO_NAME, PRIVACY_DPO_EMAIL and PRIVACY_DPO_PHONE in the
                                server settings.
                            </p>
                        </div>
                    )}
                    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                        <div>
                            <h3 className="mb-2 text-sm font-semibold text-slate-700">User Role Distribution</h3>
                            <ul className="space-y-1 text-sm">
                                {system.roles.map((r) => (
                                    <li key={r.label} className="flex justify-between gap-2">
                                        <span>{r.label}</span>
                                        <span className="tabular-nums">{r.count}</span>
                                    </li>
                                ))}
                            </ul>
                            <p className="mt-2 text-xs text-slate-500">
                                {system.active_users} of {system.users} accounts active · {system.activity_today} changes today
                            </p>
                        </div>
                        <div>
                            <h3 className="mb-2 text-sm font-semibold text-slate-700">Recent Activity</h3>
                            <ul className="space-y-2 text-sm">
                                {system.recent.map((a) => (
                                    <li key={a.id}>
                                        <span className="font-medium">{a.user}</span> {a.event} {a.subject_type.toLowerCase()} {a.subject}
                                        {a.times > 1 && <span className="text-slate-500"> · {a.times} times</span>}
                                        <span className="block text-xs text-slate-500">{when.format(new Date(a.at))}</span>
                                    </li>
                                ))}
                            </ul>
                            {can('view-audit-log') && (
                                <Link
                                    href="/audit-log"
                                    className="text-primary mt-3 inline-flex items-center gap-1 text-sm font-medium hover:underline"
                                >
                                    See all in the Audit Log <Icon name="arrow_forward" />
                                </Link>
                            )}
                        </div>
                    </div>
                </Block>
            )}
        </div>
    );
}
