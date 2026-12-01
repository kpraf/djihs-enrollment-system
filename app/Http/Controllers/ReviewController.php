<?php

namespace App\Http\Controllers;

use App\Exceptions\StaleRecordException;
use App\Models\RevisionRequest;
use App\Services\Enrollment\RevisionService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Change Requests: advisers' proposed changes to a learner's details,
 * approved or rejected by someone who can edit learner records.
 */
class ReviewController extends Controller
{
    public function index(): Response
    {
        return Inertia::render('change-requests/index', [
            'revisions' => RevisionService::present(RevisionRequest::with(['enrollment.student', 'requester:id,first_name,last_name'])
                ->where('status', RevisionRequest::PENDING)->oldest()->limit(100)->get()),
        ]);
    }

    public function approveRevision(Request $request, RevisionRequest $revision, RevisionService $service): RedirectResponse
    {
        try {
            $service->approve($revision, $request->user(), $request->input('notes'));
        } catch (StaleRecordException $e) {
            return back()->with('error', $e->getMessage());
        }

        return back()->with('success', 'Changes approved and applied.');
    }

    public function rejectRevision(Request $request, RevisionRequest $revision, RevisionService $service): RedirectResponse
    {
        $data = $request->validate(['notes' => ['required', 'string', 'max:255']]);

        try {
            $service->reject($revision, $request->user(), $data['notes']);
        } catch (StaleRecordException $e) {
            return back()->with('error', $e->getMessage());
        }

        return back()->with('success', 'Request rejected.');
    }
}
