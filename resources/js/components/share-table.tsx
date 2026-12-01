import { BarChart, TableToggle } from '@/components/charts';

export const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 1000) / 10}%` : '—');

/** Counts with their share of a total, the table behind a chart. */
export function ShareTable({ title, rows, of }: { title: string; rows: { label: string; total: number }[]; of: number }) {
    return (
        <div className="panel relative overflow-x-auto">
            <table className="w-full text-sm">
                <thead className="table-head">
                    <tr>
                        <th className="px-5 py-3 text-left font-medium">{title}</th>
                        <th className="px-5 py-3 text-right font-medium">Learners</th>
                        <th className="px-5 py-3 text-right font-medium">Share</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {rows.map((r) => (
                        <tr key={r.label}>
                            <td className="px-5 py-2.5 text-slate-900">{r.label}</td>
                            <td className="px-5 py-2.5 text-right tabular-nums">{r.total === 0 ? 'None' : r.total}</td>
                            <td className="px-5 py-2.5 text-right text-slate-600 tabular-nums">{r.total === 0 ? '—' : share(r.total, of)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** Enrolled learners by barangay, most first, with the table behind it. */
export function BarangayChart({ rows }: { rows: { label: string; total: number }[] }) {
    if (rows.length === 0) return <p className="text-sm text-slate-500">No enrolled learners yet.</p>;
    const of = rows.reduce((n, r) => n + r.total, 0);

    return (
        <>
            <BarChart
                horizontal
                values
                labels={rows.map((r) => r.label)}
                series={[{ label: 'Learners', data: rows.map((r) => r.total) }]}
                label={`Learners by barangay: ${rows.map((r) => `${r.label} ${r.total}`).join(', ')}`}
            />
            <TableToggle>
                <ShareTable title="Barangay" rows={rows} of={of} />
            </TableToggle>
        </>
    );
}
