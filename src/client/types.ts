export type SupportedLanguage = 'python' | 'typescript';
export type AppMode = 'architecture' | 'code_flow';
export type NodeCategory = 'user' | 'frontend' | 'api' | 'database' | 'service';

export interface NodeMeta {
  component: string;
  runtime: string;
  port: string;
  auth: string;
  details: string;
}

export interface ArchNode {
  id: string;
  label: string;
  tag: string;
  category: NodeCategory;
  lineNumber?: number;
  meta: NodeMeta;
}

export interface ArchEdge {
  id: string;
  from: string;
  to: string;
  label: string;
}

export interface ArchGraph {
  kind: 'dsl' | 'callgraph';
  language: string;
  lineCount: number;
  nodes: ArchNode[];
  edges: ArchEdge[];
  warnings: string[];
}

export interface ArchAnimStep {
  type: 'node' | 'edge';
  nodeId?: string;
  edgeId?: string;
  fromId?: string;
  toId?: string;
  caption: string;
}

export interface TracedVariable {
  name: string;
  display: string;
  type: string;
  changed: boolean;
  numericValue: number | null;
}

export interface TracedArray {
  name: string;
  items: { index: number; value: string; highlighted: boolean }[];
  truncated: boolean;
}

export interface TracedObject {
  name: string;
  entries: { key: string; value: string }[];
}

export interface StackFrame {
  name: string;
  argsText: string;
  isActive: boolean;
}

export interface TraceStep {
  line: number;
  description: string;
  reason: string;
  kind: 'declare' | 'assign' | 'condition' | 'call' | 'return' | 'other';
  conditionResult?: boolean;
  variables: TracedVariable[];
  arrays: TracedArray[];
  objects: TracedObject[];
  callStack: StackFrame[];
  logs: string[];
}

export interface ErrorDiagnostic {
  line: number;
  category: string;
  message: string;
  hint: string;
}

export interface TraceResult {
  ok: boolean;
  error?: string;
  diagnostic?: ErrorDiagnostic;
  needsInput?: boolean;
  inputPrompt?: string;
  steps: TraceStep[];
}

export interface ProgressEvent {
  date: string;
  timestamp: number;
  solved: boolean;
  topic: string;
  language: SupportedLanguage;
  source: 'current' | 'topic';
  problemId: string;
}
