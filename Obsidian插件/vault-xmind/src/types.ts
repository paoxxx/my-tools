export type LayoutMode = "right" | "mindmap";

export type FilterMode = "markdown" | "all" | "folders";

export interface VaultXMindSettings {
  layoutMode: LayoutMode;
  filterMode: FilterMode;
  lastRootPath: string;
  openInSplit: boolean;
  pageSize: number;
  autoCollapseThreshold: number;
  excludedNames: string[];
  collapsedPaths: string[];
  expandedPaths: string[];
  customOrder: Record<string, string[]>;
  showShortcutHint: boolean;
  escToggleFocus: boolean;
  autoHotReload: boolean;
}

export const DEFAULT_SETTINGS: VaultXMindSettings = {
  layoutMode: "right",
  filterMode: "markdown",
  lastRootPath: "",
  openInSplit: true,
  pageSize: 60,
  autoCollapseThreshold: 35,
  excludedNames: [".obsidian", ".git", ".trash", ".agents", ".DS_Store", "node_modules"],
  collapsedPaths: [],
  expandedPaths: [],
  customOrder: {},
  showShortcutHint: true,
  escToggleFocus: true,
  autoHotReload: true
};

export type MindNodeKind = "folder" | "file" | "more" | "draft";

export interface DraftNodeState {
  parentPath: string;
  kind: "file" | "folder";
  insertAfterPath?: string;
  draftText?: string;
}

export interface MindNode {
  id: string;
  path: string;
  parentPath: string | null;
  name: string;
  displayName: string;
  kind: MindNodeKind;
  extension?: string;
  depth: number;
  collapsed: boolean;
  totalChildrenCount: number;
  hiddenChildrenCount?: number;
  draftKind?: "file" | "folder";
  children: MindNode[];
}

export interface PositionedNode {
  node: MindNode;
  x: number;
  y: number;
  width: number;
  height: number;
  side: 1 | -1;
  branchIndex: number;
  color: string;
  parentId: string | null;
}

export interface LayoutEdge {
  id: string;
  fromId: string;
  toId: string;
  pathData: string;
  color: string;
  depth: number;
}

export interface LayoutResult {
  nodes: PositionedNode[];
  edges: LayoutEdge[];
  nodeMap: Map<string, PositionedNode>;
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    height: number;
  };
}
