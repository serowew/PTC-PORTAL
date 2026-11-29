export interface PredefinedMessage {
  id: string;
  label: string;
  message: string;
}

export const predefinedMessages = {
  // Incomplete grade
  incReasons: [
    {
      id: "incomplete-examination",
      label: "Incomplete Examination",
      message: "The student has not completed the required examination.",
    },
    {
      id: "incomplete-lab-examination",
      label: "Incomplete Laboratory Examination",
      message:
        "The student has not completed the required laboratory examination.",
    },
    {
      id: "incomplete-lab-activities",
      label: "Incomplete Laboratory Activities",
      message: "The student has outstanding required laboratory activities.",
    },
    {
      id: "incomplete-quiz",
      label: "Incomplete Quiz",
      message: "The student has not completed the required quiz.",
    },
    {
      id: "incomplete-assignments",
      label: "Incomplete Assignments",
      message: "The student has not submitted the required assignments.",
    },
    {
      id: "incomplete-project",
      label: "Incomplete Project",
      message: "The student has not completed the required academic project.",
    },
    {
      id: "incomplete-lecture-activities",
      label: "Incomplete Lecture Activities",
      message: "The student has outstanding required lecture activities.",
    },
    {
      id: "incomplete-midterm",
      label: "Incomplete Midterm Requirements",
      message: "The student has outstanding Midterm assessment requirements.",
    },
    {
      id: "incomplete-final",
      label: "Incomplete Final Term Requirements",
      message:
        "The student has outstanding Final Term assessment requirements.",
    },
    {
      id: "incomplete-both-terms",
      label: "Incomplete Requirements in Both Terms",
      message:
        "The student has outstanding assessment requirements in both Midterm and Final Term.",
    },
    {
      id: "multiple-outstanding-requirements",
      label: "Multiple Outstanding Requirements",
      message:
        "The student has multiple outstanding academic requirements that must be completed before a final numeric grade can be issued.",
    },
  ],

  // Attendance meeting notes
  attendanceMeetingNotes: [
    {
      id: "regular-class",
      label: "Regular Class Meeting",
      message: "Regular scheduled class meeting.",
    },
    {
      id: "lecture-session",
      label: "Lecture Session",
      message: "Scheduled lecture session.",
    },
    {
      id: "laboratory-session",
      label: "Laboratory Session",
      message: "Scheduled laboratory session.",
    },
    {
      id: "examination-session",
      label: "Examination Session",
      message: "Scheduled examination session.",
    },
    {
      id: "makeup-class",
      label: "Makeup Class",
      message: "Makeup class for a previously missed session.",
    },
    {
      id: "review-session",
      label: "Academic Review Session",
      message: "Scheduled review of academic lessons and requirements.",
    },
  ],

  // Held meetings
  attendanceHeldReasons: [
    {
      id: "held-as-scheduled",
      label: "Class Completed as Scheduled",
      message: "The class meeting was completed as scheduled.",
    },
    {
      id: "held-makeup",
      label: "Makeup Class Completed",
      message: "The scheduled makeup class was completed.",
    },
    {
      id: "held-laboratory",
      label: "Laboratory Session Completed",
      message: "The scheduled laboratory session was completed.",
    },
    {
      id: "held-examination",
      label: "Examination Conducted",
      message: "The scheduled examination was conducted.",
    },
  ],

  // Cancelled meetings
  attendanceCancellationReasons: [
    {
      id: "class-suspension",
      label: "Class Suspension",
      message: "The meeting was cancelled due to an official class suspension.",
    },
    {
      id: "faculty-unavailable",
      label: "Faculty Unavailability",
      message: "The meeting was cancelled due to faculty unavailability.",
    },
    {
      id: "school-activity",
      label: "School Activity",
      message:
        "The meeting was cancelled due to an authorized school activity.",
    },
    {
      id: "schedule-conflict",
      label: "Schedule Conflict",
      message: "The meeting was cancelled due to a scheduling conflict.",
    },
    {
      id: "class-rescheduled",
      label: "Class Rescheduled",
      message: "The original meeting was cancelled for rescheduling.",
    },
    {
      id: "duplicate-meeting",
      label: "Duplicate Meeting",
      message: "The unused meeting was created in duplicate.",
    },
    {
      id: "incorrect-meeting",
      label: "Incorrect Meeting Details",
      message:
        "The unused meeting was created with incorrect scheduling details.",
    },
  ],

  // Excused attendance
  attendanceExcusedReasons: [
    {
      id: "medical-absence",
      label: "Approved Medical Absence",
      message:
        "The student's absence was excused for an approved medical reason.",
    },
    {
      id: "authorized-school-activity",
      label: "Authorized School Activity",
      message: "The student participated in an authorized school activity.",
    },
    {
      id: "personal-emergency",
      label: "Approved Personal Emergency",
      message:
        "The student's absence was excused due to an approved personal emergency.",
    },
    {
      id: "authorized-leave",
      label: "Authorized Leave",
      message: "The student's absence was covered by an authorized leave.",
    },
  ],

  // Not applicable attendance
  attendanceNotApplicableReasons: [
    {
      id: "before-enrollment",
      label: "Before Official Enrollment",
      message:
        "The class meeting occurred before the student's official enrollment became effective.",
    },
    {
      id: "attendance-exemption",
      label: "Authorized Attendance Exemption",
      message:
        "The student has an authorized exemption from this attendance requirement.",
    },
  ],
  // Unofficial drop
  udReasons: [
    {
      id: "discontinued-attendance",
      label: "Discontinued Class Attendance",
      message:
        "The student discontinued attending classes without completing the official dropping process.",
    },
    {
      id: "repeated-absences",
      label: "Repeated Unexcused Absences",
      message:
        "The student has recorded unexcused absences requiring review for an unofficial drop.",
    },
    {
      id: "discontinued-participation",
      label: "Discontinued Class Participation",
      message:
        "The student discontinued class participation without an approved withdrawal.",
    },
  ],
  // Assessment exemptions
  assessmentNotApplicableReasons: [
    {
      id: "assessment-before-enrollment",
      label: "Before Official Enrollment",
      message:
        "The assessment occurred before the student's official enrollment became effective.",
    },
    {
      id: "authorized-assessment-exemption",
      label: "Authorized Assessment Exemption",
      message: "The student has an authorized exemption from this assessment.",
    },
    {
      id: "approved-alternative-assessment",
      label: "Approved Alternative Assessment",
      message:
        "The original assessment is not applicable under the student's approved alternative assessment arrangement.",
    },
  ],

  // Assessment removal
  assessmentRemovalReasons: [
    {
      id: "duplicate-assessment",
      label: "Duplicate Assessment",
      message: "The assessment was created in duplicate.",
    },
    {
      id: "incorrect-assessment-category",
      label: "Incorrect Grading Category",
      message: "The assessment was assigned to an incorrect grading category.",
    },
    {
      id: "incorrect-assessment-setup",
      label: "Incorrect Assessment Setup",
      message: "The assessment was created with incorrect specifications.",
    },
    {
      id: "cancelled-assessment",
      label: "Cancelled Assessment",
      message: "The scheduled assessment was cancelled.",
    },
    {
      id: "replacement-assessment",
      label: "Replacement Assessment",
      message:
        "The assessment will be replaced with an authorized alternative assessment.",
    },
    {
      id: "unused-assessment",
      label: "Unused Assessment",
      message: "The assessment was created but was not administered.",
    },
  ],
  // INC completion reasons
  incCompletionReasons: [
    {
      id: "completed-examination",
      label: "Completed Examination",
      message:
        "The student has completed the outstanding examination requirement.",
    },
    {
      id: "completed-laboratory",
      label: "Completed Laboratory Requirements",
      message:
        "The student has completed the outstanding laboratory requirements.",
    },
    {
      id: "completed-assignments",
      label: "Completed Assignments",
      message:
        "The student has submitted the outstanding required assignments.",
    },
    {
      id: "completed-project",
      label: "Completed Academic Project",
      message: "The student has completed the outstanding academic project.",
    },
    {
      id: "completed-midterm",
      label: "Completed Midterm Requirements",
      message:
        "The student has completed the outstanding Midterm assessment requirements.",
    },
    {
      id: "completed-final-term",
      label: "Completed Final Term Requirements",
      message:
        "The student has completed the outstanding Final Term assessment requirements.",
    },
    {
      id: "completed-both-terms",
      label: "Completed Both Terms",
      message:
        "The student has completed the outstanding assessment requirements in both grading terms.",
    },
    {
      id: "completed-all-requirements",
      label: "All Outstanding Requirements Completed",
      message:
        "The student has completed all outstanding academic requirements associated with the incomplete grade.",
    },
  ],

  // INC completion evidence
  incCompletionEvidence: [
    {
      id: "completed-examination-evidence",
      label: "Completed Examination Record",
      message:
        "The completed examination output and corresponding assessment record are available for Program Head review.",
    },
    {
      id: "completed-laboratory-evidence",
      label: "Completed Laboratory Output",
      message:
        "The completed laboratory outputs and corresponding assessment records are available for review.",
    },
    {
      id: "completed-assignment-evidence",
      label: "Submitted Assignment Records",
      message:
        "The submitted assignments and their corresponding assessment records are available for review.",
    },
    {
      id: "completed-project-evidence",
      label: "Completed Project Output",
      message:
        "The completed project output and evaluation records are available for review.",
    },
    {
      id: "completed-makeup-evidence",
      label: "Makeup Assessment Records",
      message:
        "The completed makeup assessment outputs and corresponding records are available for review.",
    },
    {
      id: "multiple-completion-evidence",
      label: "Multiple Completed Assessments",
      message:
        "The completed assessment outputs and supporting records for the outstanding requirements are available for Program Head review.",
    },
  ],

  // INC completion score
  incCompletionScoreReasons: [
    {
      id: "recorded-completion-score",
      label: "Record Earned Completion Score",
      message:
        "Recorded the actual score earned upon completion of the outstanding assessment.",
    },
    {
      id: "recorded-makeup-exam",
      label: "Record Makeup Examination Score",
      message:
        "Recorded the actual score earned in the completed makeup examination.",
    },
    {
      id: "recorded-laboratory-score",
      label: "Record Laboratory Completion Score",
      message:
        "Recorded the evaluated score for the completed laboratory requirement.",
    },
    {
      id: "recorded-assignment-score",
      label: "Record Completed Assignment Score",
      message: "Recorded the evaluated score for the completed assignment.",
    },
    {
      id: "recorded-project-score",
      label: "Record Completed Project Score",
      message:
        "Recorded the evaluated score for the completed academic project.",
    },
  ],

  // Replacement grade submission
  incReplacementSubmissionReasons: [
    {
      id: "submit-completed-requirements",
      label: "Outstanding Requirements Completed",
      message:
        "Submitted the calculated replacement grade after completion of the outstanding academic requirements.",
    },
    {
      id: "submit-completion-scores",
      label: "Completion Scores Recorded",
      message:
        "Submitted the replacement grade based on the recorded completion assessment scores.",
    },
    {
      id: "submit-verified-claim",
      label: "Verified Completion Claim",
      message:
        "Submitted the calculated replacement grade following verification of the completion claim and recording of the required assessment scores.",
    },
  ],
  // Individual numeric approval
  numericApprovalRemarks: [
    {
      id: "numeric-grade-verified",
      label: "Grade Calculations Verified",
      message:
        "The assessment scores, attendance records, and semester grade calculations have been reviewed and verified.",
    },
    {
      id: "numeric-grade-approved",
      label: "Semester Grade Approved",
      message:
        "The submitted semester grade has been reviewed and approved for official publication.",
    },
    {
      id: "numeric-correction-approved",
      label: "Corrected Grade Approved",
      message:
        "The requested grade corrections have been reviewed and the revised semester grade is approved.",
    },
    {
      id: "numeric-requirements-verified",
      label: "Academic Requirements Verified",
      message:
        "The required academic records and calculated semester result have been reviewed and verified.",
    },
  ],

  // Bulk numeric approval
  numericBatchApprovalRemarks: [
    {
      id: "batch-grades-verified",
      label: "Selected Grades Verified",
      message:
        "The selected semester grades and their supporting academic records have been reviewed and verified.",
    },
    {
      id: "batch-grades-approved",
      label: "Selected Grades Approved",
      message:
        "The selected numeric semester grades have been reviewed and approved for official publication.",
    },
    {
      id: "batch-calculations-verified",
      label: "Semester Calculations Verified",
      message:
        "The selected semester grade calculations have been reviewed and approved based on the submitted academic records.",
    },
  ],

  // INC evidence verification
  incEvidenceReviewNotes: [
    {
      id: "inc-outstanding-assessments-verified",
      label: "Outstanding Assessments Verified",
      message:
        "The saved assessment records and submitted evidence have been reviewed and confirm outstanding academic requirements.",
    },
    {
      id: "inc-midterm-evidence-verified",
      label: "Midterm Evidence Verified",
      message:
        "The saved Midterm assessment records have been reviewed and confirm the outstanding Midterm requirements.",
    },
    {
      id: "inc-final-evidence-verified",
      label: "Final Term Evidence Verified",
      message:
        "The saved Final Term assessment records have been reviewed and confirm the outstanding Final Term requirements.",
    },
    {
      id: "inc-both-terms-verified",
      label: "Both Terms Verified",
      message:
        "The saved assessment records for both grading terms have been reviewed and confirm outstanding academic requirements.",
    },
  ],

  // UD evidence verification
  udEvidenceReviewNotes: [
    {
      id: "ud-attendance-evidence-verified",
      label: "Attendance Evidence Verified",
      message:
        "The recorded absences and submitted supporting evidence have been reviewed and establish grounds for an unofficial drop.",
    },
    {
      id: "ud-discontinued-attendance-verified",
      label: "Discontinued Attendance Verified",
      message:
        "The attendance records and supporting documentation confirm that the student discontinued attending classes without an approved withdrawal.",
    },
    {
      id: "ud-supporting-records-verified",
      label: "Supporting Records Verified",
      message:
        "The saved attendance records and additional supporting documentation have been reviewed and verified for the unofficial drop request.",
    },
  ],

  // INC approval remarks
  incApprovalRemarks: [
    {
      id: "inc-approved",
      label: "Incomplete Grade Approved",
      message:
        "The outstanding assessment requirements have been reviewed and verified. The incomplete grade is approved for official publication.",
    },
    {
      id: "inc-midterm-approved",
      label: "Midterm INC Approved",
      message:
        "The outstanding Midterm assessment requirements have been verified and the incomplete grade is approved.",
    },
    {
      id: "inc-final-approved",
      label: "Final Term INC Approved",
      message:
        "The outstanding Final Term assessment requirements have been verified and the incomplete grade is approved.",
    },
    {
      id: "inc-both-terms-approved",
      label: "Both Terms INC Approved",
      message:
        "The outstanding assessment requirements in both grading terms have been verified and the incomplete grade is approved.",
    },
  ],

  // UD approval remarks
  udApprovalRemarks: [
    {
      id: "ud-approved",
      label: "Unofficial Drop Approved",
      message:
        "The attendance records and supporting evidence have been reviewed. The unofficial drop is approved for official publication.",
    },
    {
      id: "ud-discontinued-attendance-approved",
      label: "Discontinued Attendance Confirmed",
      message:
        "The submitted evidence confirms discontinued class attendance without an approved withdrawal. The unofficial drop is approved.",
    },
    {
      id: "ud-corrected-evidence-approved",
      label: "Corrected UD Evidence Approved",
      message:
        "The revised attendance evidence and supporting records have been reviewed and the unofficial drop is approved.",
    },
  ],
  // Numeric grade returns
  numericReturnReasons: [
    {
      id: "return-assessment-scores",
      label: "Verify Assessment Scores",
      message:
        "Please review and correct the assessment scores within the selected grading term before resubmitting.",
    },
    {
      id: "return-attendance-records",
      label: "Verify Attendance Records",
      message:
        "Please review and correct the attendance records within the selected grading term before resubmitting.",
    },
    {
      id: "return-grade-calculation",
      label: "Verify Grade Calculation",
      message:
        "Please review the recorded scores and grade calculation before resubmitting.",
    },
    {
      id: "return-missing-scores",
      label: "Missing Assessment Scores",
      message:
        "Please review the outstanding assessment entries and record the appropriate scores before resubmitting.",
    },
    {
      id: "return-na-reason",
      label: "Review N/A Entries",
      message:
        "Please review the assessment entries marked as not applicable and verify their recorded reasons.",
    },
    {
      id: "return-inconsistent-records",
      label: "Inconsistent Academic Records",
      message:
        "Please resolve the inconsistencies in the submitted academic records before resubmitting.",
    },
  ],

  // INC returns
  incReturnReasons: [
    {
      id: "return-inc-insufficient-evidence",
      label: "Insufficient INC Evidence",
      message:
        "Please provide sufficient supporting evidence for the proposed incomplete grade.",
    },
    {
      id: "return-inc-unclear-requirements",
      label: "Unclear Missing Requirements",
      message:
        "Please identify the specific outstanding academic requirements associated with the incomplete grade.",
    },
    {
      id: "return-inc-reason-revision",
      label: "Revise INC Reason",
      message:
        "Please revise the incomplete grade reason to accurately reflect the saved academic records.",
    },
    {
      id: "return-inc-inconsistent-documentation",
      label: "Inconsistent INC Documentation",
      message:
        "Please resolve the inconsistencies between the submitted INC documentation and the saved gradebook evidence.",
    },
  ],

  // UD returns
  udReturnReasons: [
    {
      id: "return-ud-insufficient-evidence",
      label: "Insufficient UD Evidence",
      message:
        "Please provide sufficient supporting evidence for the proposed unofficial drop.",
    },
    {
      id: "return-ud-attendance-documentation",
      label: "Incomplete Attendance Documentation",
      message:
        "Please clarify the attendance records supporting the unofficial drop request.",
    },
    {
      id: "return-ud-reason-revision",
      label: "Revise UD Reason",
      message:
        "Please revise the unofficial drop reason to accurately reflect the available supporting records.",
    },
    {
      id: "return-ud-withdrawal-verification",
      label: "Clarify Withdrawal Status",
      message:
        "Please clarify the student's withdrawal status and provide appropriate supporting documentation.",
    },
  ],

  // INC evidence return notes
  incReturnEvidenceNotes: [
    {
      id: "inc-evidence-missing-details",
      label: "Missing Assessment Details",
      message:
        "The submitted documentation does not sufficiently identify the outstanding assessments. Please specify the assessment names and applicable grading terms.",
    },
    {
      id: "inc-evidence-insufficient",
      label: "Insufficient Supporting Evidence",
      message:
        "Additional supporting documentation is required to establish the outstanding academic requirements associated with the incomplete grade.",
    },
    {
      id: "inc-evidence-record-mismatch",
      label: "Evidence Does Not Match Records",
      message:
        "Please reconcile the submitted explanation with the original saved assessment and attendance evidence.",
    },
    {
      id: "inc-evidence-unclear",
      label: "Clarify Evidence Summary",
      message:
        "Please revise the evidence summary to clearly explain the outstanding requirements and the supporting academic records.",
    },
  ],

  // UD evidence return notes
  udReturnEvidenceNotes: [
    {
      id: "ud-evidence-absence-details",
      label: "Clarify Recorded Absences",
      message:
        "Please identify the relevant recorded absences and explain how they support the unofficial drop request.",
    },
    {
      id: "ud-evidence-insufficient",
      label: "Insufficient Supporting Evidence",
      message:
        "Additional supporting documentation is required before the proposed unofficial drop can be approved.",
    },
    {
      id: "ud-evidence-withdrawal-status",
      label: "Withdrawal Status Unclear",
      message:
        "Please clarify whether an official withdrawal was completed and provide the supporting records for the proposed unofficial drop.",
    },
    {
      id: "ud-evidence-record-mismatch",
      label: "Evidence Does Not Match Attendance",
      message:
        "Please reconcile the submitted unofficial drop explanation with the original saved attendance records.",
    },
  ],
  // Official sheet finalization
  officialSheetFinalizationRemarks: [
    {
      id: "finalize-verified-roster",
      label: "Semester Roster Verified",
      message:
        "The official semester roster and published grades have been reviewed and verified. The sheet is ready for finalization.",
    },
    {
      id: "finalize-completed-grades",
      label: "All Grade Records Completed",
      message:
        "All required semester grade records have been reviewed, approved, and officially published. The official sheet is ready for finalization.",
    },
    {
      id: "finalize-special-outcomes",
      label: "Special Outcomes Verified",
      message:
        "The semester grade records, including applicable incomplete grades and unofficial drops, have been reviewed and verified for official sheet finalization.",
    },
    {
      id: "finalize-corrected-records",
      label: "Corrected Records Verified",
      message:
        "The required corrections have been completed and the revised official semester records have been reviewed and verified.",
    },
    {
      id: "finalize-original-date-verified",
      label: "Official Submission Records Verified",
      message:
        "The original official submission date, supporting reference, and semester grade records have been verified. The official sheet is ready for finalization.",
    },
    {
      id: "finalize-complete-review",
      label: "Official Sheet Review Completed",
      message:
        "The required review of the official semester roster, published grades, and supporting records has been completed. Finalization is authorized.",
    },
  ],
  // Official sheet reopening requests
  officialSheetReopeningReasons: [
    {
      id: "reopen-premature-recording",
      label: "Premature Sheet Recording",
      message:
        "The official sheet was recorded before the required semester grading process was completed.",
    },
    {
      id: "reopen-outstanding-grades",
      label: "Outstanding Grade Records",
      message:
        "The official sheet requires reopening to allow completion of outstanding semester grade records.",
    },
    {
      id: "reopen-returned-submissions",
      label: "Pending Returned Submissions",
      message:
        "The official sheet requires reopening to allow Faculty to address returned grade submissions.",
    },
    {
      id: "reopen-academic-corrections",
      label: "Required Academic Corrections",
      message:
        "Reopening is requested to permit necessary corrections to unresolved academic records.",
    },
    {
      id: "reopen-incorrect-recording",
      label: "Incorrect Submission Recording",
      message:
        "The original official sheet submission was recorded incorrectly and requires correction before verification.",
    },
  ],

  // Reopening approval
  officialSheetReopeningApprovalReasons: [
    {
      id: "approve-premature-recording",
      label: "Premature Recording Confirmed",
      message:
        "The premature recording of the official sheet has been reviewed and reopening is approved.",
    },
    {
      id: "approve-outstanding-grades",
      label: "Outstanding Grades Confirmed",
      message:
        "The outstanding semester grade records have been reviewed and reopening is approved to allow their completion.",
    },
    {
      id: "approve-required-corrections",
      label: "Required Corrections Verified",
      message:
        "The requested academic corrections have been reviewed and reopening is approved subject to existing grading permissions.",
    },
    {
      id: "approve-valid-reopening",
      label: "Valid Reopening Request",
      message:
        "The reopening request and supporting circumstances have been reviewed and the request is approved.",
    },
  ],

  // Reopening rejection
  officialSheetReopeningRejectionReasons: [
    {
      id: "reject-insufficient-justification",
      label: "Insufficient Justification",
      message:
        "The submitted reason does not provide sufficient justification for reopening the official sheet.",
    },
    {
      id: "reject-no-correction-required",
      label: "No Correction Required",
      message:
        "The reviewed records do not establish a need to reopen the official sheet.",
    },
    {
      id: "reject-insufficient-documentation",
      label: "Insufficient Supporting Documentation",
      message:
        "Additional supporting documentation is required to justify the reopening request.",
    },
    {
      id: "reject-inconsistent-request",
      label: "Inconsistent Request Details",
      message:
        "The reopening request does not accurately reflect the available official sheet records.",
    },
    {
      id: "reject-unnecessary-reopening",
      label: "Reopening Not Necessary",
      message:
        "The reported concern does not require reopening of the official sheet. The request is rejected.",
    },
  ],
  // Create grading submission window
  gradingPeriodCreateReasons: [
    {
      id: "create-semester-window",
      label: "Semester Grading Preparation",
      message:
        "Created the combined grading submission window in preparation for the semester grading period.",
    },
    {
      id: "create-academic-period",
      label: "Academic Period Setup",
      message:
        "Configured the grading submission window for the selected academic year and semester.",
    },
  ],

  // Open grading submissions
  gradingPeriodOpenReasons: [
    {
      id: "open-scheduled-submission",
      label: "Scheduled Submission Period",
      message:
        "Opened the grading submission window according to the scheduled grading period.",
    },
    {
      id: "open-semester-submission",
      label: "Semester Grade Submission",
      message:
        "Opened the submission window to allow Faculty to submit their combined semester grades for review.",
    },
    {
      id: "open-authorized-submission",
      label: "Authorized Grade Submission",
      message:
        "Opened the authorized grading submission period for the department.",
    },
  ],

  // Close grading submissions
  gradingPeriodCloseReasons: [
    {
      id: "close-deadline-reached",
      label: "Submission Deadline Reached",
      message:
        "Closed the grading submission window following the established submission deadline.",
    },
    {
      id: "close-submissions-completed",
      label: "Grade Submissions Completed",
      message:
        "Closed the submission window following completion of the required grade submissions.",
    },
    {
      id: "close-review-period",
      label: "Proceed to Grade Review",
      message:
        "Closed the grading submission window to proceed with the review of submitted semester grades.",
    },
    {
      id: "close-authorized",
      label: "Authorized Closure",
      message:
        "Closed the grading submission window following an authorized administrative decision.",
    },
  ],

  // Reopen grading submissions
  gradingPeriodReopenReasons: [
    {
      id: "reopen-pending-grades",
      label: "Pending Grade Submissions",
      message:
        "Reopened the submission window to allow Faculty to complete outstanding semester grade submissions.",
    },
    {
      id: "reopen-returned-grades",
      label: "Returned Grade Corrections",
      message:
        "Reopened the submission window to allow Faculty to address returned grades and resubmit the corrected records.",
    },
    {
      id: "reopen-technical-issue",
      label: "Technical Submission Issue",
      message:
        "Reopened the grading submission window following a reported technical issue that affected grade submission.",
    },
    {
      id: "reopen-authorized-extension",
      label: "Authorized Additional Submission Period",
      message:
        "Reopened the grading submission window to provide an authorized additional period for grade submission.",
    },
  ],

  // Change submission deadline
  gradingPeriodDeadlineReasons: [
    {
      id: "deadline-additional-time",
      label: "Additional Submission Time",
      message:
        "Extended the grading submission deadline to provide additional time for Faculty to complete grade submissions.",
    },
    {
      id: "deadline-technical-issue",
      label: "Technical Issue Adjustment",
      message:
        "Adjusted the submission deadline due to a reported technical issue affecting grade submissions.",
    },
    {
      id: "deadline-academic-calendar",
      label: "Academic Calendar Adjustment",
      message:
        "Adjusted the grading submission deadline to align with the revised academic calendar.",
    },
    {
      id: "deadline-returned-grades",
      label: "Additional Correction Time",
      message:
        "Adjusted the submission deadline to allow additional time for authorized grade corrections.",
    },
    {
      id: "deadline-administrative-adjustment",
      label: "Authorized Deadline Adjustment",
      message:
        "Adjusted the grading submission deadline following an authorized administrative decision.",
    },
  ],
  // INC claim verification
  incClaimVerificationRemarks: [
    {
      id: "claim-completion-verified",
      label: "Completion Evidence Verified",
      message:
        "The submitted completion evidence and actual completion date have been reviewed and verified.",
    },
    {
      id: "claim-examination-verified",
      label: "Completed Examination Verified",
      message:
        "The completed examination and supporting assessment records have been reviewed and verified.",
    },
    {
      id: "claim-laboratory-verified",
      label: "Laboratory Requirements Verified",
      message:
        "The completed laboratory requirements and supporting records have been reviewed and verified.",
    },
    {
      id: "claim-academic-requirements-verified",
      label: "Academic Requirements Verified",
      message:
        "The completion of the outstanding academic requirements has been verified against the available supporting evidence.",
    },
    {
      id: "claim-timely-completion-verified",
      label: "Completion Within Deadline Verified",
      message:
        "The supporting records confirm that the outstanding requirements were completed within the prescribed INC completion period.",
    },
  ],

  // INC claim rejection
  incClaimRejectionRemarks: [
    {
      id: "claim-insufficient-evidence",
      label: "Insufficient Completion Evidence",
      message:
        "The submitted evidence is insufficient to verify completion of the outstanding academic requirements.",
    },
    {
      id: "claim-unverified-date",
      label: "Completion Date Cannot Be Verified",
      message:
        "The actual completion date could not be verified using the available supporting records.",
    },
    {
      id: "claim-incomplete-requirements",
      label: "Outstanding Requirements Remain",
      message:
        "The available records indicate that the required academic work has not been fully completed.",
    },
    {
      id: "claim-inconsistent-records",
      label: "Inconsistent Completion Records",
      message:
        "The submitted completion information is inconsistent with the available supporting academic records.",
    },
    {
      id: "claim-deadline-not-met",
      label: "Completion Deadline Not Met",
      message:
        "The supporting records establish that the outstanding academic requirements were not completed within the prescribed INC completion period.",
    },
  ],

  // Modern INC replacement approval
  incReplacementApprovalRemarks: [
    {
      id: "replacement-scores-verified",
      label: "Completion Scores Verified",
      message:
        "The recorded completion scores and supporting assessment records have been reviewed and the calculated replacement grade is approved.",
    },
    {
      id: "replacement-calculation-verified",
      label: "Replacement Calculation Verified",
      message:
        "The completed assessment records and resulting semester grade calculation have been reviewed and verified for replacement grade approval.",
    },
    {
      id: "replacement-completion-verified",
      label: "Completed Requirements Verified",
      message:
        "The outstanding academic requirements and corresponding completion scores have been verified. The proposed replacement grade is approved.",
    },
    {
      id: "replacement-registrar-processing",
      label: "Approved for Registrar Processing",
      message:
        "The completion evidence and calculated replacement grade have been reviewed and approved for authorized Registrar processing.",
    },
  ],

  // INC grade change approval
  incGradeChangeApprovalRemarks: [
    {
      id: "inc-change-approved",
      label: "Completed Grade Approved",
      message:
        "The completed academic requirements and proposed grade have been reviewed and approved.",
    },
    {
      id: "inc-change-corrected-approved",
      label: "Corrected Request Approved",
      message:
        "The revised completion request and supporting academic records have been reviewed and approved.",
    },
    {
      id: "inc-change-registrar-processing",
      label: "Approved for Registrar Processing",
      message:
        "The proposed completed grade is approved and may proceed to authorized Registrar processing.",
    },
  ],

  // INC grade change return
  incGradeChangeReturnReasons: [
    {
      id: "inc-change-verify-score",
      label: "Verify Proposed Grade",
      message:
        "Please review the proposed completed grade and its supporting assessment records before resubmitting.",
    },
    {
      id: "inc-change-add-evidence",
      label: "Additional Evidence Required",
      message:
        "Please provide additional supporting documentation confirming completion of the outstanding academic requirements.",
    },
    {
      id: "inc-change-correct-details",
      label: "Correct Completion Details",
      message:
        "Please review and correct the submitted completion information before resubmitting the request.",
    },
    {
      id: "inc-change-clarify-date",
      label: "Clarify Completion Date",
      message:
        "Please clarify the actual completion date and provide the corresponding supporting records.",
    },
  ],
  // Transfer credit approval
  transferCreditedReasons: [
    {
      id: "transfer-equivalent-subject",
      label: "Equivalent Subject Verified",
      message:
        "The previous-school subject has been reviewed and satisfies the mapped PTC curriculum requirement.",
    },
    {
      id: "transfer-equivalent-content",
      label: "Equivalent Course Content",
      message:
        "The reviewed course content is academically equivalent to the proposed PTC subject.",
    },
    {
      id: "transfer-requirements-satisfied",
      label: "Academic Requirements Satisfied",
      message:
        "The previous-school subject satisfies the applicable academic requirements for transfer credit.",
    },
    {
      id: "transfer-records-verified",
      label: "Supporting Records Verified",
      message:
        "The submitted academic records and proposed subject equivalency have been reviewed and verified.",
    },
  ],

  // Transfer credit rejection
  transferNotCreditedReasons: [
    {
      id: "transfer-content-mismatch",
      label: "Different Course Content",
      message:
        "The previous-school subject does not sufficiently match the academic content of the proposed PTC subject.",
    },
    {
      id: "transfer-insufficient-units",
      label: "Insufficient Academic Units",
      message:
        "The previous-school subject does not satisfy the applicable academic unit requirements.",
    },
    {
      id: "transfer-no-equivalent",
      label: "No Valid Subject Equivalency",
      message:
        "No suitable PTC curriculum subject equivalency has been established.",
    },
    {
      id: "transfer-insufficient-records",
      label: "Insufficient Supporting Records",
      message:
        "The available academic records are insufficient to establish eligibility for transfer credit.",
    },
    {
      id: "transfer-requirements-not-met",
      label: "Academic Requirements Not Met",
      message:
        "The previous-school subject does not meet the applicable academic requirements for transfer credit.",
    },
    {
      id: "transfer-duplicate-credit",
      label: "Duplicate Subject Credit",
      message:
        "The proposed subject credit would duplicate an already satisfied curriculum requirement.",
    },
  ],

  // Return transfer evaluation
  transferEvaluationReturnReasons: [
    {
      id: "transfer-return-transcript",
      label: "Verify Transcript Information",
      message:
        "Please review and verify the previous-school transcript information before resubmitting the evaluation.",
    },
    {
      id: "transfer-return-equivalency",
      label: "Correct Subject Equivalency",
      message:
        "Please review and correct the proposed PTC subject equivalencies before resubmitting.",
    },
    {
      id: "transfer-return-missing-documents",
      label: "Missing Supporting Documents",
      message:
        "Please provide the missing supporting academic documents required for the transfer evaluation.",
    },
    {
      id: "transfer-return-units",
      label: "Verify Academic Units",
      message:
        "Please verify the recorded academic units against the student's official academic records.",
    },
    {
      id: "transfer-return-student-details",
      label: "Correct Student Information",
      message:
        "Please review and correct the student information associated with the transfer evaluation.",
    },
    {
      id: "transfer-return-inconsistent-records",
      label: "Inconsistent Academic Records",
      message:
        "Please resolve the inconsistencies in the submitted academic records and proposed subject mappings.",
    },
  ],

  // Transfer evaluation completion
  transferEvaluationCompletionRemarks: [
    {
      id: "transfer-complete-review",
      label: "Academic Review Completed",
      message:
        "All submitted transfer subjects and proposed equivalencies have been reviewed. The academic evaluation is complete.",
    },
    {
      id: "transfer-complete-decisions",
      label: "Subject Decisions Finalized",
      message:
        "All subject credit decisions have been reviewed and finalized according to the applicable academic requirements.",
    },
    {
      id: "transfer-complete-corrections",
      label: "Corrected Evaluation Verified",
      message:
        "The corrected transfer evaluation and supporting academic records have been reviewed and verified.",
    },
    {
      id: "transfer-complete-registrar",
      label: "Evaluation Ready for Registrar",
      message:
        "The academic evaluation has been completed and is ready for the applicable Registrar processing.",
    },
  ],
  // Registrar INC conversion
  registrarIncConversionRemarks: [
    {
      id: "registrar-inc-conversion-verified",
      label: "Approved INC Completion Verified",
      message:
        "The approved INC completion and supporting academic records have been reviewed and verified for official grade conversion.",
    },
    {
      id: "registrar-inc-timely-completion",
      label: "Timely Completion Verified",
      message:
        "The verified completion records confirm that the outstanding academic requirements were completed within the prescribed INC completion period.",
    },
    {
      id: "registrar-inc-replacement-verified",
      label: "Approved Replacement Grade Verified",
      message:
        "The Program Head-approved replacement grade and corresponding completion records have been reviewed for official grade conversion.",
    },
    {
      id: "registrar-inc-amendment-authorized",
      label: "Authorized Grade Amendment",
      message:
        "The approved INC replacement grade has been reviewed and authorized for processing through the official grading sheet amendment procedure.",
    },
  ],

  // Registrar legacy INC processing
  registrarLegacyIncRemarks: [
    {
      id: "registrar-legacy-inc-verified",
      label: "Approved Completion Verified",
      message:
        "The approved INC completion has been reviewed and verified for posting to the official academic record.",
    },
    {
      id: "registrar-legacy-inc-records-reviewed",
      label: "Supporting Records Reviewed",
      message:
        "The supporting completion records and Program Head-approved grade have been reviewed for official processing.",
    },
    {
      id: "registrar-legacy-inc-authorized",
      label: "Authorized Grade Posting",
      message:
        "The approved grade change has been reviewed and authorized for posting to the student's official academic record.",
    },
  ],

  // Admission verification
  admissionVerificationRemarks: [
    {
      id: "admission-verification-complete",
      label: "Verification Completed",
      message:
        "The applicant has completed the required in-person verification and the submitted records have been verified.",
    },
    {
      id: "admission-documents-verified",
      label: "Original Documents Verified",
      message:
        "The applicant's original documents have been reviewed and verified against the submitted application information.",
    },
    {
      id: "admission-identity-verified",
      label: "Applicant Identity Verified",
      message:
        "The applicant's identity and personal information have been reviewed and verified.",
    },
    {
      id: "admission-academic-records-verified",
      label: "Academic Records Verified",
      message:
        "The applicant's academic records have been reviewed and verified.",
    },
    {
      id: "admission-ready-for-import",
      label: "Ready for Official Import",
      message:
        "The required admission verification checks have been completed. The application is ready for the applicable official student record import process.",
    },
  ],

  // Admission correction
  admissionCorrectionReasons: [
    {
      id: "admission-correct-personal-information",
      label: "Incorrect Personal Information",
      message:
        "Please review and correct the personal information that does not match your official supporting documents.",
    },
    {
      id: "admission-correct-contact-information",
      label: "Incorrect Contact Information",
      message: "Please provide accurate and updated contact information.",
    },
    {
      id: "admission-correct-address",
      label: "Incorrect Address",
      message: "Please review and correct your submitted residential address.",
    },
    {
      id: "admission-incomplete-documents",
      label: "Incomplete Requirements",
      message:
        "Please provide the outstanding admission requirements for further verification.",
    },
    {
      id: "admission-original-documents-needed",
      label: "Original Documents Required",
      message:
        "Please present the required original documents to the Registrar for verification.",
    },
    {
      id: "admission-correct-academic-records",
      label: "Incorrect Academic Information",
      message:
        "Please review and correct your previous-school information and provide the corresponding academic records.",
    },
    {
      id: "admission-clarify-applicant-type",
      label: "Incorrect Applicant Type",
      message:
        "Please confirm your applicant classification and provide the applicable supporting requirements.",
    },
    {
      id: "admission-confirm-program",
      label: "Confirm Preferred Program",
      message:
        "Please confirm your preferred academic program with the Registrar.",
    },
    {
      id: "admission-duplicate-review",
      label: "Possible Duplicate Record",
      message:
        "A possible existing student or account record requires further verification before the application can proceed.",
    },
    {
      id: "admission-in-person-verification",
      label: "In-Person Verification Required",
      message:
        "Please visit the Registrar's Office to complete the required in-person admission verification.",
    },
  ],

  // Admission rejection
  admissionRejectionReasons: [
    {
      id: "admission-reject-requirements",
      label: "Admission Requirements Not Met",
      message:
        "The application has been reviewed and does not meet the applicable admission requirements.",
    },
    {
      id: "admission-reject-identity",
      label: "Identity Could Not Be Verified",
      message:
        "The applicant's identity could not be verified using the available supporting documents.",
    },
    {
      id: "admission-reject-records",
      label: "Academic Records Could Not Be Verified",
      message:
        "The submitted academic records could not be verified using the available supporting documents.",
    },
    {
      id: "admission-reject-duplicate",
      label: "Confirmed Duplicate Application",
      message:
        "The application has been confirmed as a duplicate of an existing admission or official student record.",
    },
    {
      id: "admission-reject-inconsistent-information",
      label: "Unresolved Information Discrepancies",
      message:
        "The discrepancies between the submitted application information and supporting records remain unresolved.",
    },
    {
      id: "admission-reject-withdrawal",
      label: "Confirmed Applicant Withdrawal",
      message:
        "The application has been closed following the applicant's confirmed withdrawal from the admission process.",
    },
  ], // Individual subject placement
  enrollmentAssignmentReasons: [
    {
      id: "enrollment-assign-regular",
      label: "Regular Subject Placement",
      message: "Registrar assigned the Regular subject offering.",
    },
    {
      id: "enrollment-assign-retake",
      label: "Retake Subject Placement",
      message: "Registrar assigned the Retake subject offering.",
    },
    {
      id: "enrollment-assign-carry-over",
      label: "Carry Over Subject Placement",
      message: "Registrar assigned the Carry Over subject offering.",
    },
    {
      id: "enrollment-assign-conflict",
      label: "Resolve Schedule Conflict",
      message: "Changed the subject offering to resolve a schedule conflict.",
    },
    {
      id: "enrollment-assign-capacity",
      label: "Section Capacity Adjustment",
      message:
        "Assigned the subject to an eligible offering with available capacity.",
    },
    {
      id: "enrollment-assign-correction",
      label: "Correct Subject Placement",
      message: "Corrected the subject offering assignment.",
    },
    {
      id: "enrollment-assign-section",
      label: "Section Reassignment",
      message: "Reassigned the subject to another eligible section.",
    },
  ],

  // Bulk Regular subject placement
  enrollmentBulkAssignmentReasons: [
    {
      id: "enrollment-bulk-regular",
      label: "Regular Section Placement",
      message: "Registrar assigned Regular subjects to the selected section.",
    },
    {
      id: "enrollment-bulk-capacity",
      label: "Available Section Capacity",
      message:
        "Assigned Regular subjects to an eligible section with available capacity.",
    },
    {
      id: "enrollment-bulk-correction",
      label: "Correct Section Placement",
      message:
        "Corrected the section placement of the student's Regular subjects.",
    },
    {
      id: "enrollment-bulk-schedule",
      label: "Schedule Adjustment",
      message:
        "Adjusted Regular subject placement to resolve scheduling conflicts.",
    },
  ],

  // Add enrollment subject
  enrollmentAddSubjectReasons: [
    {
      id: "enrollment-add-subject",
      label: "Add Eligible Subject",
      message: "Registrar added subject.",
    },
    {
      id: "enrollment-add-retake",
      label: "Add Retake Subject",
      message: "Added an eligible previously failed subject for retake.",
    },
    {
      id: "enrollment-add-carry-over",
      label: "Add Carry Over Subject",
      message: "Added an eligible outstanding curriculum subject.",
    },
    {
      id: "enrollment-add-missing",
      label: "Missing Curriculum Subject",
      message:
        "Added an eligible curriculum subject missing from the enrollment.",
    },
    {
      id: "enrollment-add-correction",
      label: "Enrollment Subject Correction",
      message:
        "Added the appropriate subject to correct the enrollment subject list.",
    },
  ],

  // Replace enrollment subject
  enrollmentReplacementReasons: [
    {
      id: "enrollment-replace-incorrect",
      label: "Incorrect Subject Assignment",
      message: "Registrar replaced an incorrectly assigned enrollment subject.",
    },
    {
      id: "enrollment-replace-curriculum",
      label: "Curriculum Requirement Correction",
      message:
        "Replaced the incorrectly enrolled subject with an eligible curriculum subject.",
    },
    {
      id: "enrollment-replace-eligibility",
      label: "Academic Eligibility Correction",
      message:
        "Replaced the enrolled subject to comply with the student's academic eligibility.",
    },
    {
      id: "enrollment-replace-selection",
      label: "Incorrect Subject Selection",
      message:
        "Corrected the subject selection by replacing it with the appropriate eligible subject.",
    },
  ],

  // Enrollment approval
  enrollmentApprovalRemarks: [
    {
      id: "enrollment-approve-verified",
      label: "Enrollment Fully Verified",
      message:
        "Registrar verified enrollment subjects, offerings, academic eligibility, enrollment types, irregular placement, schedule, and capacity.",
    },
    {
      id: "enrollment-approve-regular",
      label: "Regular Enrollment Verified",
      message:
        "The Regular enrollment and assigned subject offerings have been reviewed and verified.",
    },
    {
      id: "enrollment-approve-irregular",
      label: "Irregular Enrollment Verified",
      message:
        "The student's irregular subject placements and academic eligibility have been reviewed and verified.",
    },
    {
      id: "enrollment-approve-corrected",
      label: "Enrollment Corrections Completed",
      message:
        "The required enrollment corrections have been completed and verified.",
    },
    {
      id: "enrollment-approve-validation",
      label: "Enrollment Validation Passed",
      message:
        "The enrollment has passed the required academic, schedule, placement, and capacity validations.",
    },
  ],

  // Enrollment rejection
  enrollmentRejectionReasons: [
    {
      id: "enrollment-reject-prerequisite",
      label: "Prerequisite Requirements Not Met",
      message:
        "The enrollment contains subjects for which the required prerequisites have not been satisfied.",
    },
    {
      id: "enrollment-reject-eligibility",
      label: "Academic Eligibility Not Met",
      message:
        "The submitted enrollment does not satisfy the applicable academic eligibility requirements.",
    },
    {
      id: "enrollment-reject-placement",
      label: "Unresolved Subject Placement",
      message:
        "The required subject offering placements could not be completed or verified.",
    },
    {
      id: "enrollment-reject-conflict",
      label: "Unresolved Schedule Conflict",
      message: "The enrollment contains unresolved class schedule conflicts.",
    },
    {
      id: "enrollment-reject-requirements",
      label: "Incomplete Enrollment Requirements",
      message:
        "The required enrollment information or supporting requirements remain incomplete.",
    },
    {
      id: "enrollment-reject-withdrawal",
      label: "Confirmed Student Withdrawal",
      message:
        "The enrollment was rejected following the student's confirmed request to withdraw the submitted enrollment.",
    },
  ],
  // Class offering cancellation
  offeringCancellationReasons: [
    {
      id: "offering-cancel-duplicate",
      label: "Duplicate Class Offering",
      message:
        "Cancelled the duplicate class offering to prevent conflicting academic records.",
    },
    {
      id: "offering-cancel-incorrect-subject",
      label: "Incorrect Subject Offering",
      message: "Cancelled the incorrectly created subject offering.",
    },
    {
      id: "offering-cancel-insufficient-enrollment",
      label: "Insufficient Enrollment",
      message:
        "Cancelled the class offering due to insufficient student enrollment.",
    },
    {
      id: "offering-cancel-section",
      label: "Section Reorganization",
      message:
        "Cancelled the class offering following an authorized section reorganization.",
    },
    {
      id: "offering-cancel-curriculum",
      label: "Curriculum Correction",
      message:
        "Cancelled the class offering to correct an academic curriculum setup error.",
    },
    {
      id: "offering-cancel-administrative",
      label: "Authorized Cancellation",
      message:
        "Cancelled the class offering following an authorized administrative decision.",
    },
  ],

  // Section subject cancellation
  sectionSubjectCancellationReasons: [
    {
      id: "section-subject-cancel-duplicate",
      label: "Duplicate Section Subject",
      message: "Cancelled the duplicate subject assignment within the section.",
    },
    {
      id: "section-subject-cancel-incorrect",
      label: "Incorrect Subject Assignment",
      message: "Cancelled the incorrectly assigned section subject.",
    },
    {
      id: "section-subject-cancel-curriculum",
      label: "Curriculum Setup Correction",
      message: "Cancelled the section subject to correct the curriculum setup.",
    },
    {
      id: "section-subject-cancel-term",
      label: "Incorrect Academic Term",
      message:
        "Cancelled the section subject because it was prepared for an incorrect academic term.",
    },
    {
      id: "section-subject-cancel-section",
      label: "Section Reorganization",
      message:
        "Cancelled the section subject following an authorized section reorganization.",
    },
  ],

  // Special and retake offerings
  specialOfferingCreationReasons: [
    {
      id: "special-offering-retake",
      label: "Retake Failed Subject",
      message:
        "Created a special subject offering for eligible students who need to retake a previously failed subject.",
    },
    {
      id: "special-offering-carry-over",
      label: "Carry Over Subject",
      message:
        "Created a special subject offering for eligible students with outstanding curriculum requirements.",
    },
    {
      id: "special-offering-irregular",
      label: "Irregular Student Accommodation",
      message:
        "Created a special subject offering to accommodate the academic requirements of eligible irregular students.",
    },
    {
      id: "special-offering-graduating",
      label: "Graduating Student Requirements",
      message:
        "Created a special subject offering to accommodate outstanding academic requirements of eligible graduating students.",
    },
    {
      id: "special-offering-transfer",
      label: "Transfer Student Requirements",
      message:
        "Created a special subject offering to accommodate outstanding curriculum requirements of eligible transfer students.",
    },
    {
      id: "special-offering-unavailable",
      label: "Regular Offering Unavailable",
      message:
        "Created a special subject offering because the required subject is unavailable in the regular academic term offerings.",
    },
    {
      id: "special-offering-authorized",
      label: "Authorized Special Class",
      message:
        "Created a special subject offering based on an authorized academic requirement.",
    },
  ],

  // Professor assignment rejection
  professorAssignmentRejectionReasons: [
    {
      id: "professor-reject-schedule-conflict",
      label: "Schedule Conflict",
      message: "The proposed professor has a conflicting teaching schedule.",
    },
    {
      id: "professor-reject-workload",
      label: "Teaching Workload Limit",
      message:
        "The proposed assignment is not suitable based on the professor's current teaching workload.",
    },
    {
      id: "professor-reject-availability",
      label: "Professor Unavailable",
      message:
        "The proposed professor is unavailable for the assigned class schedule.",
    },
    {
      id: "professor-reject-qualification",
      label: "Subject Qualification Requirements",
      message:
        "The proposed professor does not satisfy the applicable subject assignment requirements.",
    },
    {
      id: "professor-reject-department",
      label: "Department Assignment Restriction",
      message:
        "The proposed professor does not satisfy the applicable department assignment requirements.",
    },
    {
      id: "professor-reject-existing-assignment",
      label: "Retain Current Professor",
      message:
        "The existing professor assignment will be retained following the review.",
    },
    {
      id: "professor-reject-reassessment",
      label: "Assignment Requires Reassessment",
      message:
        "The proposed professor assignment requires further academic and administrative review.",
    },
    {
      id: "professor-reject-administrative",
      label: "Administrative Decision",
      message:
        "The proposed professor assignment was not approved following an authorized administrative review.",
    },
  ],

  // Transfer evaluation preparation
  registrarTransferEvaluationRemarks: [
    {
      id: "registrar-transfer-initial",
      label: "Initial Transfer Evaluation",
      message: "Prepared an initial transfer evaluation for academic review.",
    },
    {
      id: "registrar-transfer-transcript",
      label: "Transcript Received",
      message:
        "The previous-school transcript has been received for transfer evaluation.",
    },
    {
      id: "registrar-transfer-mapping",
      label: "Subject Equivalency Review",
      message:
        "Prepared the previous-school academic records for subject equivalency review.",
    },
    {
      id: "registrar-transfer-returning",
      label: "Returning Student Evaluation",
      message:
        "Prepared an evaluation of the student's previous academic records and outstanding curriculum requirements.",
    },
    {
      id: "registrar-transfer-documents-pending",
      label: "Supporting Documents Pending",
      message:
        "Additional supporting academic documents are required before the evaluation can be completed.",
    },
    {
      id: "registrar-transfer-credit-review",
      label: "Transfer Credit Assessment",
      message:
        "Prepared the academic records for assessment of eligible transfer credits.",
    },
  ],

  // Previous-school transcript remarks
  transferSourceSubjectRemarks: [
    {
      id: "transfer-source-passed",
      label: "Passed",
      message: "Passed",
    },
    {
      id: "transfer-source-failed",
      label: "Failed",
      message: "Failed",
    },
    {
      id: "transfer-source-completed",
      label: "Completed",
      message: "Completed",
    },
    {
      id: "transfer-source-incomplete",
      label: "Incomplete",
      message: "Incomplete",
    },
    {
      id: "transfer-source-inc",
      label: "INC",
      message: "INC",
    },
    {
      id: "transfer-source-dropped",
      label: "Dropped",
      message: "Dropped",
    },
    {
      id: "transfer-source-withdrawn",
      label: "Withdrawn",
      message: "Withdrawn",
    },
    {
      id: "transfer-source-credited",
      label: "Credited",
      message: "Credited",
    },
  ],
  // Document request processing
  documentProcessingRemarks: [
    {
      id: "document-payment-verified",
      label: "Payment Verified",
      message:
        "Payment has been verified. The document request is ready for processing.",
    },
    {
      id: "document-preparation-started",
      label: "Document Preparation",
      message: "The requested document is being prepared by the Registrar.",
    },
    {
      id: "document-academic-record-review",
      label: "Academic Records Review",
      message:
        "The student's academic records are being reviewed for document preparation.",
    },
    {
      id: "document-enrollment-verification",
      label: "Enrollment Verification",
      message:
        "The student's enrollment information is being reviewed for the requested document.",
    },
    {
      id: "document-final-verification",
      label: "Pending Final Verification",
      message:
        "The requested document is undergoing final verification before completion.",
    },
    {
      id: "document-printing-preparation",
      label: "Document Printing",
      message: "The requested document is being prepared for printing.",
    },
  ],

  // Document request completion
  documentCompletionRemarks: [
    {
      id: "document-completed",
      label: "Document Preparation Completed",
      message:
        "The requested document has been successfully prepared and verified.",
    },
    {
      id: "document-ready-pickup",
      label: "Ready for Pickup",
      message:
        "The requested document is ready for collection at the Registrar's Office.",
    },
    {
      id: "document-released",
      label: "Released to Student",
      message:
        "The requested document has been prepared and released to the student.",
    },
    {
      id: "document-cor-prepared",
      label: "COR Prepared",
      message:
        "The Certificate of Registration has been prepared for the requested academic period.",
    },
    {
      id: "document-cor-released",
      label: "COR Released",
      message:
        "The Certificate of Registration has been verified and released to the student.",
    },
    {
      id: "document-printed",
      label: "Document Printed",
      message:
        "The requested document has been verified and printed successfully.",
    },
  ],
} satisfies Record<string, readonly PredefinedMessage[]>;

export type PredefinedMessageGroup = keyof typeof predefinedMessages;

export function getPredefinedMessages(
  group: PredefinedMessageGroup,
): readonly PredefinedMessage[] {
  return predefinedMessages[group];
}
// Announcement templates

export interface AnnouncementTemplate {
  id: string;
  label: string;
  title: string;
  content: string;
}

export const registrarAnnouncementTemplates: readonly AnnouncementTemplate[] = [
  {
    id: "enrollment-schedule",
    label: "Enrollment Schedule",
    title: "Enrollment Schedule Announcement",
    content:
      "Please be informed that enrollment for [ACADEMIC TERM] will be conducted from [START DATE] to [END DATE].\n\n" +
      "Students are advised to complete their enrollment requirements and regularly check the Student Portal for updates regarding their enrollment status.\n\n" +
      "For inquiries, please coordinate with the Registrar's Office.",
  },
  {
    id: "enrollment-reminder",
    label: "Enrollment Reminder",
    title: "Reminder to Complete Enrollment",
    content:
      "All concerned students are reminded to review their enrollment information and complete any outstanding requirements before the enrollment deadline on [DEADLINE].\n\n" +
      "Please check your Student Portal regularly for updates and instructions.",
  },
  {
    id: "admission-verification",
    label: "Admission Verification",
    title: "Admission Verification Reminder",
    content:
      "Applicants are reminded to complete the required in-person admission verification at the Registrar's Office.\n\n" +
      "Please bring the required original supporting documents and follow the instructions provided for your application.\n\n" +
      "Regularly check your application status for further updates.",
  },
  {
    id: "grades-available",
    label: "Grades Available",
    title: "Availability of Semester Grades",
    content:
      "Please be informed that the officially published grades for [ACADEMIC TERM] are available through the Student Portal.\n\n" +
      "Students may access their academic grades using their respective accounts.\n\n" +
      "For concerns regarding academic grades, please coordinate with the appropriate Faculty member or academic office.",
  },
  {
    id: "class-schedule",
    label: "Class Schedule Announcement",
    title: "Class Schedule Availability",
    content:
      "The published class schedules for [ACADEMIC TERM] are available through the Student Portal.\n\n" +
      "Students are advised to review their assigned subjects, class days, and meeting times before attending their classes.\n\n" +
      "Please monitor official announcements for any schedule adjustments.",
  },
  {
    id: "schedule-adjustment",
    label: "Class Schedule Adjustment",
    title: "Class Schedule Adjustment Notice",
    content:
      "Please be advised of the following class schedule adjustment effective [DATE]:\n\n" +
      "[DETAILS]\n\n" +
      "All concerned students and Faculty members are advised to review their updated schedules through the portal.",
  },
  {
    id: "document-request",
    label: "Document Request Reminder",
    title: "Academic Document Request Reminder",
    content:
      "Students requesting academic documents are advised to follow the available document request procedures through the Student Portal.\n\n" +
      "Please complete the applicable requirements and monitor your request status regularly.\n\n" +
      "For assistance, coordinate with the Registrar's Office.",
  },
  {
    id: "registrar-office-advisory",
    label: "Registrar Office Advisory",
    title: "Registrar Office Advisory",
    content:
      "Please be informed of the following Registrar Office advisory effective [DATE]:\n\n" +
      "[DETAILS]\n\n" +
      "All concerned students and personnel are advised to take note of this announcement.",
  },
  {
    id: "inc-completion-reminder",
    label: "INC Completion Reminder",
    title: "Incomplete Grade Completion Reminder",
    content:
      "Students with Incomplete (INC) grades are reminded to coordinate with their assigned instructors regarding their outstanding academic requirements.\n\n" +
      "Please comply with your applicable INC completion deadline and follow the authorized completion procedures.",
  },
  {
    id: "general-academic-reminder",
    label: "General Academic Reminder",
    title: "Academic Reminder",
    content:
      "All concerned students are reminded to regularly check the Student Portal for academic information, enrollment updates, class schedules, grades, and official announcements.\n\n" +
      "For academic concerns, please coordinate with the appropriate college office.",
  },
];

export function hasUnfilledAnnouncementFields(
  title: string,
  content: string,
): boolean {
  const placeholders =
    /\[(ACADEMIC TERM|START DATE|END DATE|DEADLINE|DATE|DETAILS)\]/i;

  return placeholders.test(`${title}\n${content}`);
}
