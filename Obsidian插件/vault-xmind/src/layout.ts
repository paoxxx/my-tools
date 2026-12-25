import { LayoutEdge, LayoutMode, LayoutResult, MindNode, PositionedNode } from "./types";

const BRANCH_COLORS = [
  "#4F6EF7", // 靛蓝
  "#10B981", // 翠绿
  "#F59E0B", // 琥珀橙
  "#EC4899", // 玫红
  "#8B5CF6", // 紫罗兰
  "#06B6D4", // 青碧
  "#EF4444", // 珊瑚红
  "#6366F1"  // 蓝紫
];

const LEVEL_GAP_X = 54;
const SIBLING_GAP_Y = 12;
const ROOT_BRANCH_GAP_Y = 18;

let measureCtx: CanvasRenderingContext2D | null = null;
let cachedFontFamily: string | null = null;

function getUiFontFamily(): string {
  if (cachedFontFamily) return cachedFontFamily;
  try {
    const computed = window.getComputedStyle(document.body).fontFamily;
    cachedFontFamily =
      computed ||
      '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  } catch {
    cachedFontFamily =
      '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  }
  return cachedFontFamily;
}

function measureExactTextWidth(text: string, fontSize: number, fontWeight: number): number {
  if (!text) return 0;

  if (!measureCtx && typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    measureCtx = canvas.getContext("2d");
  }

  if (measureCtx) {
    measureCtx.font = `${fontWeight} ${fontSize}px ${getUiFontFamily()}`;
    const measured = measureCtx.measureText(text).width;
    // 预留少量余量抵消不同缩放比例下的子像素字距差异，保证绝不截断
    return Math.ceil(measured * 1.03);
  }

  // Fallback 估算
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 255 ? fontSize * 1.05 : fontSize * 0.62;
  }
  return Math.ceil(width);
}

function measureNodeSize(node: MindNode): { width: number; height: number } {
  if (node.kind === "draft") {
    return { width: 236, height: 36 };
  }

  if (node.kind === "more") {
    const textW = measureExactTextWidth(node.displayName, 12, 400);
    return {
      width: Math.max(120, textW + 28),
      height: 30
    };
  }

  // 水平内边距(24) + 图标(15) + 间距(7) + 安全余量(10) = 56
  const baseChromeW = 56;

  if (node.depth === 0) {
    const textW = measureExactTextWidth(node.displayName, 15.5, 700);
    return {
      width: Math.max(96, textW + baseChromeW + 12),
      height: 48
    };
  }

  const badgeText = node.kind === "folder" ? String(node.totalChildrenCount) : "";
  const badgeW =
    node.kind === "folder"
      ? Math.max(22, measureExactTextWidth(badgeText, 11, 500) + 14) + 8
      : 0;

  if (node.depth === 1) {
    const textW = measureExactTextWidth(node.displayName, 13.8, 600);
    return {
      width: Math.max(76, textW + baseChromeW + badgeW),
      height: 38
    };
  }

  const fontWeight = node.kind === "folder" ? 550 : 400;
  const textW = measureExactTextWidth(node.displayName, 13, fontWeight);
  return {
    width: Math.max(68, textW + baseChromeW + badgeW),
    height: 33
  };
}

interface MeasureEntry {
  node: MindNode;
  width: number;
  height: number;
  subtreeHeight: number;
  children: MeasureEntry[];
}

function measureSubtree(node: MindNode): MeasureEntry {
  const { width, height } = measureNodeSize(node);
  const childEntries = node.children.map(measureSubtree);

  if (childEntries.length === 0) {
    return { node, width, height, subtreeHeight: height, children: [] };
  }

  const gap = node.depth === 0 ? ROOT_BRANCH_GAP_Y : SIBLING_GAP_Y;
  const childrenTotalH =
    childEntries.reduce((sum, c) => sum + c.subtreeHeight, 0) +
    gap * (childEntries.length - 1);

  return {
    node,
    width,
    height,
    subtreeHeight: Math.max(height, childrenTotalH),
    children: childEntries
  };
}

function buildCurvePath(from: PositionedNode, to: PositionedNode): string {
  const side = to.side;
  const startX = side === 1 ? from.x + from.width : from.x;
  const startY = from.y + from.height / 2;
  const endX = side === 1 ? to.x : to.x + to.width;
  const endY = to.y + to.height / 2;

  const dx = Math.abs(endX - startX);
  const cpOffset = Math.max(24, dx * 0.52);
  const cp1X = startX + side * cpOffset;
  const cp2X = endX - side * cpOffset;

  return `M ${startX} ${startY} C ${cp1X} ${startY}, ${cp2X} ${endY}, ${endX} ${endY}`;
}

export function computeMindMapLayout(root: MindNode, mode: LayoutMode): LayoutResult {
  const rootMeasure = measureSubtree(root);
  const nodes: PositionedNode[] = [];
  const edges: LayoutEdge[] = [];
  const nodeMap = new Map<string, PositionedNode>();

  const rootX = -rootMeasure.width / 2;
  const rootY = -rootMeasure.height / 2;
  const rootPos: PositionedNode = {
    node: root,
    x: rootX,
    y: rootY,
    width: rootMeasure.width,
    height: rootMeasure.height,
    side: 1,
    branchIndex: -1,
    color: "#3B82F6",
    parentId: null
  };
  nodes.push(rootPos);
  nodeMap.set(root.id, rootPos);

  function layoutSubtree(
    entry: MeasureEntry,
    parentPos: PositionedNode,
    anchorX: number,
    topY: number,
    side: 1 | -1,
    branchIndex: number,
    color: string
  ): void {
    const nodeY = topY + (entry.subtreeHeight - entry.height) / 2;
    const nodeX = side === 1 ? anchorX : anchorX - entry.width;

    const pos: PositionedNode = {
      node: entry.node,
      x: nodeX,
      y: nodeY,
      width: entry.width,
      height: entry.height,
      side,
      branchIndex,
      color,
      parentId: parentPos.node.id
    };

    nodes.push(pos);
    nodeMap.set(entry.node.id, pos);
    edges.push({
      id: `${parentPos.node.id}->${entry.node.id}`,
      fromId: parentPos.node.id,
      toId: entry.node.id,
      pathData: buildCurvePath(parentPos, pos),
      color,
      depth: entry.node.depth
    });

    if (entry.children.length === 0) return;

    const gap = SIBLING_GAP_Y;
    const totalChildrenH =
      entry.children.reduce((sum, c) => sum + c.subtreeHeight, 0) +
      gap * (entry.children.length - 1);

    let cursorY = topY + (entry.subtreeHeight - totalChildrenH) / 2;
    const nextAnchorX =
      side === 1 ? nodeX + entry.width + LEVEL_GAP_X : nodeX - LEVEL_GAP_X;

    let subFolderColorIdx = 0;
    for (const child of entry.children) {
      // 二级文件夹也各自获得鲜明独立的分支色，方便区分各业务模块
      let childColor = color;
      if (child.node.depth === 2 && child.node.kind === "folder") {
        childColor = BRANCH_COLORS[(branchIndex + subFolderColorIdx) % BRANCH_COLORS.length];
        subFolderColorIdx += 1;
      }
      layoutSubtree(child, pos, nextAnchorX, cursorY, side, branchIndex, childColor);
      cursorY += child.subtreeHeight + gap;
    }
  }

  function layoutRootSide(
    entries: Array<{ entry: MeasureEntry; branchIndex: number }>,
    side: 1 | -1
  ): void {
    if (entries.length === 0) return;
    const gap = ROOT_BRANCH_GAP_Y;
    const totalH =
      entries.reduce((sum, item) => sum + item.entry.subtreeHeight, 0) +
      gap * (entries.length - 1);
    let cursorY = -totalH / 2;
    const anchorX =
      side === 1 ? rootX + rootMeasure.width + LEVEL_GAP_X + 10 : rootX - LEVEL_GAP_X - 10;

    for (const { entry, branchIndex } of entries) {
      const color = BRANCH_COLORS[branchIndex % BRANCH_COLORS.length];
      layoutSubtree(entry, rootPos, anchorX, cursorY, side, branchIndex, color);
      cursorY += entry.subtreeHeight + gap;
    }
  }

  if (mode === "right" || rootMeasure.children.length <= 2) {
    const rightList = rootMeasure.children.map((entry, idx) => ({ entry, branchIndex: idx }));
    layoutRootSide(rightList, 1);
  } else {
    const rightList: Array<{ entry: MeasureEntry; branchIndex: number }> = [];
    const leftList: Array<{ entry: MeasureEntry; branchIndex: number }> = [];
    let rightH = 0;
    let leftH = 0;

    rootMeasure.children.forEach((entry, idx) => {
      if (rightH <= leftH) {
        rightList.push({ entry, branchIndex: idx });
        rightH += entry.subtreeHeight + ROOT_BRANCH_GAP_Y;
      } else {
        leftList.push({ entry, branchIndex: idx });
        leftH += entry.subtreeHeight + ROOT_BRANCH_GAP_Y;
      }
    });

    layoutRootSide(rightList, 1);
    layoutRootSide(leftList, -1);
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x + n.width);
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y + n.height);
  }

  if (!Number.isFinite(minX)) {
    minX = -100;
    maxX = 100;
    minY = -50;
    maxY = 50;
  }

  return {
    nodes,
    edges,
    nodeMap,
    bounds: {
      minX,
      maxX,
      minY,
      maxY,
      width: maxX - minX,
      height: maxY - minY
    }
  };
}
