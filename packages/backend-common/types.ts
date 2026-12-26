const TYPES = {
    IpcHandlerRegistry: Symbol.for('IpcHandlerRegistry'),
    ChatStreamingService: Symbol.for('ChatStreamingService'),
    AcpAgentRuntimeService: Symbol.for('AcpAgentRuntimeService'),
    WorkflowRunStreamingService: Symbol.for('WorkflowRunStreamingService'),
    ModelProviderService: Symbol.for('ModelProviderService'),
    StreamingChatController: Symbol.for('StreamingChatController'),
    Controller: Symbol.for('Controller'),
    WorkflowExecutionService: Symbol.for('WorkflowExecutionService'),
    TaskExecutionService: Symbol.for('TaskExecutionService'),
    TaskSchedulerService: Symbol.for('TaskSchedulerService'),
    WorkspaceExecutionLockService: Symbol.for('WorkspaceExecutionLockService'),
    OpenMcpOAuthPage: Symbol.for('OpenMcpOAuthPage'),
    MemoryApplicationService: Symbol.for('MemoryApplicationService'),
    WorkspaceMemoryDispatchGate: Symbol.for('WorkspaceMemoryDispatchGate'),
    WorkspaceMemoryReviewRegistry: Symbol.for('WorkspaceMemoryReviewRegistry'),
    WorkspaceMemoryExportSink: Symbol.for('WorkspaceMemoryExportSink'),
    DraftService: Symbol.for('DraftService'),
    ModelTurnPreparation: Symbol.for('ModelTurnPreparation'),
    TurnReviewService: Symbol.for('TurnReviewService'),
};

export { TYPES };
