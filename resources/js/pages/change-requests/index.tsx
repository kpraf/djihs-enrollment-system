import { PageHeader } from '@/components/page-header';
import { RevisionCard, type Revision } from '@/components/revision-card';
import AppLayout from '@/layouts/app-layout';
import { Head } from '@inertiajs/react';

interface Props {
    revisions: Revision[];
}

/** Advisers' requests to change a learner's details, waiting for someone who can edit records. */
export default function ChangeRequests({ revisions }: Props) {
    return (
        <AppLayout>
            <Head title="Change Requests" />
            <PageHeader
                title="Change Requests"
                description="Advisers' requests to change a learner's details. Nothing changes until you approve. The LRN, name, birth date and sex can't be requested here; only the Registrar corrects them."
            />
            <div className="space-y-4">
                {revisions.length === 0 && <div className="panel px-6 py-12 text-center text-slate-500">No change requests are waiting.</div>}
                {revisions.map((r) => (
                    <RevisionCard key={r.id} revision={r} canDecide showLearner />
                ))}
            </div>
        </AppLayout>
    );
}
