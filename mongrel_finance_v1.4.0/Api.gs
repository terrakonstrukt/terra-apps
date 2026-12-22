/**
 * Mongrel Finance v1.0.0 — Api.gs (from Terra Finance v1.14.0)
 * Every action the page may ask for. Each runs only through api_call (Auth.gs), with the signed-in person.
 * Access is checked inside each function (need_).
 */
function api_() {
  return {
    // start-up and account
    boot: bootApi_, bulkEdit: bulkEditApi_, bulkBatches: bulkBatchesApi_, bulkUndo: bulkUndoApi_, mySessions: mySessionsApi_, endMySession: endMySessionApi_, lists: listsApi_, refreshLinks: refreshLinksApi_, changePassword: changePasswordApi_, signOut: signOutApi_,
    // setup lists
    saveAccount: saveAccountApi_, deleteAccount: deleteAccountApi_, saveCategory: saveCategoryApi_, deleteCategory: deleteCategoryApi_, saveParty: savePartyApi_, deleteParty: deletePartyApi_, saveSettings: saveSettingsApi_, projectNames: projectNamesApi_, renameProject: renameProjectApi_,
    listUsers: listUsersApi_, saveUser: saveUserApi_, sendLink: sendLinkApi_,
    // transactions
    listTxns: listTxnsApi_, getTxn: getTxnApi_, saveTxn: saveTxnApi_, editTxnInfo: editTxnInfoApi_, voidTxn: voidTxnApi_,
    uploadReceipt: uploadReceiptApi_, lastPayroll: lastPayrollApi_,
    // dues and matching (Links 6 and 7)
    listDues: listDuesApi_, dueCandidates: dueCandidatesApi_, suggestDues: suggestDuesApi_, matchTxn: matchTxnApi_, recordDuePayment: recordDuePaymentApi_, unmatch: unmatchApi_,
    // loans, capital, dividends (Link 7)
    financeView: financeViewApi_, saveLoanReceived: saveLoanReceivedApi_, saveLoanPayment: saveLoanPaymentApi_,
    saveLoanDue: saveLoanDueApi_, deleteLoanDue: deleteLoanDueApi_, setLoanStatus: setLoanStatusApi_, editLoan: editLoanApi_,
    saveCapital: saveCapitalApi_, declareDividend: declareDividendApi_, payDividend: payDividendApi_, deleteFinanceRow: deleteFinanceRowApi_,
    // home, reports, reconciling
    dashboard: dashboardApi_, report: reportApi_, reconView: reconViewApi_, saveRecon: saveReconApi_, lockMonth: lockMonthApi_,
    rebuildActuals: rebuildActualsApi_, flushActuals: flushActualsApi_
  };
}
