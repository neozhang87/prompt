import { useText } from "../../shared/i18n";
import { useEffect, useRef, useState, type ReactElement } from "react";
import type { Act, Section } from "@studio/ipc-client";
import type { BookState } from "../project/useBook";
import {
  ROOT_ID,
  section,
  act,
  categories,
  categoryIds,
  allEntries,
  findCategory,
  mapCategory,
  removeCategory,
  cloneSection,
  cloneCategory,
  moveEntry,
  orderedEntries,
  type DragSource,
  type EntryAnchor,
} from "../project/tree";
import "./outline.css";

type TreeTarget =
  | { kind: "project" }
  | { kind: "category"; categoryId: string }
  | { kind: "section"; categoryId: string; sectionId: string };
type TreeClipboard =
  | { mode: "cut"; id: string; kind: "category" | "section" }
  | { mode: "copy"; kind: "category"; item: Act }
  | { mode: "copy"; kind: "section"; item: Section };
type DropTarget = { parentId: string; anchor?: EntryAnchor };
type InlineEdit = {
  kind: "分类" | "文件";
  categoryId: string;
  value: string;
  sectionId?: string;
  renaming?: boolean;
  parentId?: string;
  root?: boolean;
};

export function Outline({
  state,
  busy,
  onEditSettings,
}: {
  onEditSettings?: () => void;
  state: BookState;
  busy: boolean;
}) {
  const tr = useText();
  const { book, current, change } = state;
  const [pending, setPending] = useState<InlineEdit>();
  const [context, setContext] = useState<{
    x: number;
    y: number;
    target: TreeTarget;
  }>();
  const [clipboard, setClipboard] = useState<TreeClipboard>();
  const [selectedCategory, setSelectedCategory] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const inlineInput = useRef<HTMLInputElement>(null);
  const pendingRef = useRef<InlineEdit | undefined>(undefined);
  const dragRef = useRef<DragSource | undefined>(undefined);
  const [dropTarget, setDropTarget] = useState<DropTarget>();
  useEffect(() => {
    if (pending) inlineInput.current?.focus();
  }, [pending?.kind, pending?.categoryId]);
  useEffect(() => {
    if (current && !selectedCategory) setSelectedCategory(current.id);
  }, [current?.id]);
  async function refresh() {
    if (!book?.id || busy || refreshing) return;
    setRefreshing(true);
    try {
      await state.refresh();
    } catch (e) {
      console.error("刷新项目失败", e);
    } finally {
      setRefreshing(false);
    }
  }
  const heading = (
    <div className="sidebarHeading chapterHeading">
      <h2>{tr("章节管理")}</h2>
      {book && (
        <button
          title={tr("编辑全局设定")}
          aria-label={tr("编辑全局设定")}
          disabled={!onEditSettings}
          onClick={onEditSettings}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 20l1-5L17 3l4 4L9 19z M14 6l4 4" />
          </svg>
        </button>
      )}
    </div>
  );
  if (!book || !current)
    return (
      <div className="chapterNavigator">
        {heading}
        <div className="projectTreeRoot">{tr("临时创作")}</div>
        <div className="sidebarEmpty">{tr("选择项目后查看分类和文件。")}</div>
      </div>
    );
  const data = book;
  const acts = data.acts;
  const rootSections = data.sections ?? [];
  const allCategories = categories(acts);
  const allCollapsed =
    allCategories.length > 0 &&
    allCategories.every((a) => collapsed.includes(a.id));
  const activeCategory = current;
  function update(next: Act[], active = data.active) {
    change({ ...data, acts: next, active });
  }
  function replaceSections(
    categoryId: string,
    next: Section[],
    active = data.active,
  ) {
    if (categoryId === ROOT_ID) {
      change({ ...data, sections: next, active });
      return;
    }
    update(
      mapCategory(acts, categoryId, (a) => ({ ...a, sections: next })),
      active,
    );
  }
  // pendingRef 与 state 同步，保证 Enter、Escape 与失焦同时到达时只处理一次。
  function clearPending() {
    pendingRef.current = undefined;
    setPending(undefined);
  }
  function beginPending(next: InlineEdit) {
    pendingRef.current = next;
    setPending(next);
  }
  function changePending(value: string) {
    const target = pendingRef.current;
    if (!target) return;
    const next = { ...target, value };
    pendingRef.current = next;
    setPending(next);
  }
  function submitPending() {
    const target = pendingRef.current;
    if (!target || busy || refreshing) return;
    pendingRef.current = undefined;
    const title = target.value.trim();
    // 内容为空视为放弃创建或重命名，直接收起输入框。
    if (!title) {
      setPending(undefined);
      return;
    }
    if (target.renaming) {
      if (target.kind === "分类")
        update(
          mapCategory(acts, target.categoryId, (a) => ({ ...a, name: title })),
        );
      else {
        const list = target.root
          ? rootSections
          : findCategory(acts, target.categoryId)!.sections;
        replaceSections(
          target.categoryId,
          list.map((s) =>
            s.id === target.sectionId ? { ...s, name: title } : s,
          ),
        );
      }
      setPending(undefined);
      return;
    }
    if (target.kind === "分类") {
      const category = act(title);
      setSelectedCategory(category.id);
      // 新增项置顶，保留已有同级项的顺序。
      if (target.parentId)
        update(
          mapCategory(acts, target.parentId, (a) => ({
            ...a,
            children: [category, ...(a.children ?? [])],
          })),
        );
      else update([category, ...acts]);
    } else {
      const file = section(title);
      if (target.root) {
        setSelectedCategory(ROOT_ID);
        replaceSections(ROOT_ID, [file, ...rootSections], file.id);
      } else {
        const targetCategory =
          findCategory(acts, target.categoryId) ?? activeCategory;
        setSelectedCategory(targetCategory.id);
        replaceSections(
          targetCategory.id,
          [file, ...targetCategory.sections],
          file.id,
        );
      }
    }
    setPending(undefined);
  }
  function addInline(kind: "分类" | "文件", categoryId = "", root = false) {
    if (kind === "文件") {
      // 根目录模式：文件直接挂到项目根 sections（categoryId 用 ROOT_ID 标识）。
      if (root || categoryId === ROOT_ID) {
        setSelectedCategory(ROOT_ID);
        beginPending({ kind, categoryId: ROOT_ID, value: "", root: true });
        return;
      }
      const targetId = categoryId || activeCategory.id;
      setSelectedCategory(targetId);
      setCollapsed((old) => old.filter((id) => id !== targetId));
      beginPending({ kind, categoryId: targetId, value: "" });
    } else {
      // 根目录模式：parentId 为空，提交后插入 acts 顶层。
      const reference =
        root ||
        categoryId === ROOT_ID ||
        (!categoryId && selectedCategory === ROOT_ID)
          ? ""
          : categoryId ||
            (findCategory(acts, selectedCategory)?.id ?? activeCategory.id);
      if (reference) setSelectedCategory(reference);
      setCollapsed((old) => old.filter((id) => id !== reference));
      beginPending({
        kind,
        categoryId: reference,
        value: "",
        parentId: reference || undefined,
      });
    }
  }
  // 空白区域右键属于项目级操作，新建内容落在项目根目录，与当前选中分类无关。
  function blankTarget(): TreeTarget {
    return { kind: "project" };
  }
  // 拖拽改变归属：分类可拖到任意分类或根，但不能拖进自身子树；文件可拖到任意分类或根。
  function startDrag(e: React.DragEvent, source: DragSource) {
    if (busy || refreshing) {
      e.preventDefault();
      return;
    }
    clearPending();
    setContext(undefined);
    dragRef.current = source;
    e.dataTransfer.effectAllowed = "move";
    // 传非空标记，部分 WebView 中空数据会取消拖拽启动。
    e.dataTransfer.setData("text/plain", "studio:tree-move");
  }
  function canDropTo(target: string, anchor?: EntryAnchor) {
    const source = dragRef.current;
    if (!source || busy || refreshing || anchor?.id === source.id) return false;
    if (source.kind === "category") {
      if (target === source.id) return false;
      if (target !== ROOT_ID) {
        const item = findCategory(acts, source.id);
        if (!item || categoryIds(item).includes(target)) return false;
      }
    }
    return true;
  }
  function allowDrop(e: React.DragEvent, target: string, anchor?: EntryAnchor) {
    // 始终拦截冒泡，避免无效目标（如拖到自身子树）把落点泄露给外层根目录。
    e.stopPropagation();
    if (!canDropTo(target, anchor)) {
      setDropTarget(undefined);
      e.dataTransfer.dropEffect = "none";
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (
      dropTarget?.parentId !== target ||
      dropTarget.anchor?.id !== anchor?.id ||
      dropTarget.anchor?.position !== anchor?.position
    )
      setDropTarget({ parentId: target, anchor });
  }
  function finishDrag() {
    dragRef.current = undefined;
    setDropTarget(undefined);
  }
  function dropInto(e: React.DragEvent, target: string, anchor?: EntryAnchor) {
    e.preventDefault();
    e.stopPropagation();
    const source = dragRef.current;
    const valid = canDropTo(target, anchor);
    finishDrag();
    if (!source || !valid) return;
    const next = moveEntry(data, source, target, anchor);
    if (next === data) return;
    change(next);
    setSelectedCategory(target === ROOT_ID ? ROOT_ID : target);
    if (target !== ROOT_ID)
      setCollapsed((old) => old.filter((id) => id !== target));
  }
  function rowDestination(
    e: React.DragEvent,
    kind: DragSource["kind"],
    id: string,
    parentId: string,
  ): DropTarget {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.height > 0) {
      const ratio = (e.clientY - rect.top) / rect.height;
      if (kind === "section" || ratio < 0.25 || ratio > 0.75) {
        return {
          parentId,
          anchor: { id, position: ratio < 0.5 ? "before" : "after" },
        };
      }
    }
    return { parentId: kind === "category" ? id : parentId };
  }
  function rowDragOver(
    e: React.DragEvent,
    kind: DragSource["kind"],
    id: string,
    parentId: string,
  ) {
    const destination = rowDestination(e, kind, id, parentId);
    allowDrop(e, destination.parentId, destination.anchor);
  }
  function rowDrop(
    e: React.DragEvent,
    kind: DragSource["kind"],
    id: string,
    parentId: string,
  ) {
    const destination = rowDestination(e, kind, id, parentId);
    dropInto(e, destination.parentId, destination.anchor);
  }
  function insideTarget(id: string) {
    return dropTarget?.parentId === id && !dropTarget.anchor;
  }
  function insertionClass(id: string, position: EntryAnchor["position"]) {
    return (
      dropTarget?.anchor?.id === id && dropTarget.anchor.position === position
    );
  }
  function showContext(e: React.MouseEvent, target: TreeTarget) {
    e.preventDefault();
    e.stopPropagation();
    if (busy || refreshing) return;
    clearPending();
    if (target.kind === "category") setSelectedCategory(target.categoryId);
    if (target.kind === "section") {
      setSelectedCategory(target.categoryId);
      state.activate(target.sectionId);
    }
    setContext({
      x: Math.min(e.clientX, window.innerWidth - 232),
      y: Math.min(e.clientY, window.innerHeight - 300),
      target,
    });
  }
  function startRename() {
    if (!context || context.target.kind === "project") return;
    const target = context.target;
    if (target.kind === "category") {
      const item = findCategory(acts, target.categoryId);
      if (item)
        beginPending({
          kind: "分类",
          categoryId: item.id,
          value: item.name,
          renaming: true,
        });
    } else {
      const list =
        target.categoryId === ROOT_ID
          ? rootSections
          : (findCategory(acts, target.categoryId)?.sections ?? []);
      const item = list.find((s) => s.id === target.sectionId);
      if (item)
        beginPending({
          kind: "文件",
          categoryId: target.categoryId,
          sectionId: item.id,
          value: item.name,
          renaming: true,
          root: target.categoryId === ROOT_ID,
        });
    }
    setContext(undefined);
  }
  function cutOrCopy(mode: "cut" | "copy") {
    if (!context || context.target.kind === "project") return;
    const target = context.target;
    const isRoot = target.categoryId === ROOT_ID;
    const category = isRoot ? undefined : findCategory(acts, target.categoryId);
    if (target.kind === "category" && !category) return;
    if (mode === "cut") {
      setClipboard({
        mode,
        kind: target.kind,
        id: target.kind === "category" ? category!.id : target.sectionId,
      });
    } else if (target.kind === "category") {
      setClipboard({ mode, kind: "category", item: category! });
    } else {
      const list = isRoot ? rootSections : (category?.sections ?? []);
      const item = list.find((s) => s.id === target.sectionId);
      if (item) setClipboard({ mode, kind: "section", item });
    }
    setContext(undefined);
  }
  function paste() {
    if (!context || !clipboard || busy || refreshing) return;
    const target = context.target;
    setContext(undefined);
    if (clipboard.mode === "cut") setClipboard(undefined);
    // 剪切仅记录 ID，粘贴时获取最新内容，已删除的节点不会被恢复。
    if (clipboard.kind === "category") {
      const item =
        clipboard.mode === "cut"
          ? findCategory(acts, clipboard.id)
          : cloneCategory(clipboard.item);
      if (!item) return;
      const next =
        clipboard.mode === "cut" ? removeCategory(acts, item.id) : acts;
      update([item, ...next]);
      setSelectedCategory(item.id);
    } else {
      // 项目级目标粘贴到根目录，其余粘贴到目标分类。
      const destination =
        target.kind === "project" ? ROOT_ID : target.categoryId;
      if (destination !== ROOT_ID && !findCategory(acts, destination)) return;
      const source =
        clipboard.mode === "cut"
          ? allEntries(data).find((x) => x.section.id === clipboard.id)
          : undefined;
      const item =
        clipboard.mode === "copy"
          ? cloneSection(clipboard.item)
          : source?.section;
      if (!item) return;
      let nextActs = acts;
      let nextSections = rootSections;
      if (source) {
        if (source.act.id === ROOT_ID)
          nextSections = nextSections.filter((s) => s.id !== item.id);
        else
          nextActs = mapCategory(nextActs, source.act.id, (a) => ({
            ...a,
            sections: a.sections.filter((s) => s.id !== item.id),
          }));
      }
      if (destination === ROOT_ID) nextSections = [...nextSections, item];
      else
        nextActs = mapCategory(nextActs, destination, (a) => ({
          ...a,
          sections: [...a.sections, item],
        }));
      change({
        ...data,
        acts: nextActs,
        sections: nextSections,
        active: item.id,
      });
      setSelectedCategory(destination);
      if (destination !== ROOT_ID)
        setCollapsed((old) => old.filter((id) => id !== destination));
    }
  }
  function deleteTarget() {
    if (!context || context.target.kind === "project") return;
    const target = context.target;
    const isRoot = target.categoryId === ROOT_ID;
    const label =
      target.kind === "category"
        ? findCategory(acts, target.categoryId)?.name
        : (isRoot
            ? rootSections
            : (findCategory(acts, target.categoryId)?.sections ?? [])
          ).find((s) => s.id === target.sectionId)?.name;
    if (!window.confirm(tr("确定永久删除“{{name}}”吗？", { name: label })))
      return;
    let next: Act[] = acts;
    let nextSections = rootSections;
    let active = data.active;
    if (target.kind === "category")
      next = removeCategory(acts, target.categoryId);
    else if (isRoot)
      nextSections = rootSections.filter((s) => s.id !== target.sectionId);
    else
      next = mapCategory(acts, target.categoryId, (a) => ({
        ...a,
        sections: a.sections.filter((s) => s.id !== target.sectionId),
      }));
    let remaining = allEntries({ ...data, acts: next, sections: nextSections });
    if (!next.length && !nextSections.length) {
      const replacement = { ...act("第 1 章"), sections: [section()] };
      next = [replacement];
      nextSections = [];
      remaining = allEntries({ ...data, acts: next, sections: nextSections });
    } else if (!remaining.length) {
      const first = next[0];
      next = mapCategory(next, first.id, (a) => ({
        ...a,
        sections: [section()],
      }));
      remaining = allEntries({ ...data, acts: next, sections: nextSections });
    }
    if (!remaining.some((x) => x.section.id === active))
      active = remaining[0].section.id;
    change({ ...data, acts: next, sections: nextSections, active });
    setContext(undefined);
  }
  function createFromContext(kind: "分类" | "文件") {
    const target = context?.target;
    setContext(undefined);
    // 项目级目标（含空白区域右键、项目名右键）一律在根目录创建。
    if (!target || target.kind === "project") {
      addInline(kind, "", true);
      return;
    }
    addInline(kind, target.categoryId);
  }
  function pinFromContext() {
    const target = context?.target;
    if (target?.kind === "section") {
      state.pinTab(target.sectionId);
      setContext(undefined);
    }
  }
  const selectSection = state.activate;
  function toggleCategory(id: string) {
    setSelectedCategory(id);
    setCollapsed((old) =>
      old.includes(id) ? old.filter((x) => x !== id) : [...old, id],
    );
  }
  // 点击名称：首次只选中，再次点击才切换收缩；箭头按钮仍直接切换。
  function clickCategoryName(id: string) {
    if (busy || refreshing) return;
    // 小节所在的分类也是新文件的默认位置。只有分类页已经打开时，再点名称才切换展开状态。
    const alreadyOpen = state.category?.id === id;
    setSelectedCategory(id);
    state.openCategory(id);
    if (alreadyOpen) toggleCategory(id);
  }
  function renderCategoryInput() {
    if (pending?.kind !== "分类" || pending.renaming) return null;
    return (
      <div className="chapterTreeRow inlineCreateRow">
        <span className="treeChevron">▾</span>
        <input
          ref={inlineInput}
          aria-label={tr("新分类名称")}
          placeholder={tr("输入分类名称")}
          value={pending.value}
          onChange={(e) => changePending(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submitPending();
            } else if (e.key === "Escape") clearPending();
          }}
          onBlur={() => submitPending()}
        />
      </div>
    );
  }
  function renderFileInput() {
    if (pending?.kind !== "文件" || pending.renaming) return null;
    return (
      <div className="sectionTreeRow inlineCreateRow">
        <span className="sectionLeading">
          <span className="sectionDot" />
        </span>
        <input
          ref={inlineInput}
          aria-label={tr("新文件名称")}
          placeholder={tr("输入文件名称")}
          value={pending.value}
          onChange={(e) => changePending(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submitPending();
            } else if (e.key === "Escape") clearPending();
          }}
          onBlur={() => submitPending()}
        />
      </div>
    );
  }
  function renderFile(file: Section, parentId: string): ReactElement {
    return (
      <div
        className={
          "sectionTreeRow" +
          (!state.category && state.tabs.length && data.active === file.id
            ? " active"
            : "")
        }
        key={file.id}
        data-insert-before={insertionClass(file.id, "before") || undefined}
        data-insert-after={insertionClass(file.id, "after") || undefined}
        draggable={!busy && !refreshing}
        onDragStart={(e) =>
          startDrag(e, { kind: "section", id: file.id, from: parentId })
        }
        onDragEnd={finishDrag}
        onDragOver={(e) => rowDragOver(e, "section", file.id, parentId)}
        onDrop={(e) => rowDrop(e, "section", file.id, parentId)}
        onContextMenu={(e) =>
          showContext(e, {
            kind: "section",
            categoryId: parentId,
            sectionId: file.id,
          })
        }
      >
        <span className="sectionLeading">
          <span className="sectionDot" />
        </span>
        {pending?.renaming &&
        pending.kind === "文件" &&
        pending.sectionId === file.id ? (
          <input
            className="treeInlineInput"
            ref={inlineInput}
            aria-label={tr("重命名文件")}
            value={pending.value}
            onChange={(e) => changePending(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitPending();
              } else if (e.key === "Escape") clearPending();
            }}
            onBlur={() => submitPending()}
          />
        ) : (
          <button
            className="treeName"
            draggable={!busy && !refreshing}
            disabled={busy}
            onClick={() => {
              setSelectedCategory(parentId);
              selectSection(file.id);
            }}
            onDoubleClick={() => {
              setSelectedCategory(parentId);
              state.pinTab(file.id);
            }}
            title={file.name}
          >
            {file.name}
          </button>
        )}
      </div>
    );
  }
  function renderCategory(category: Act, parentId: string): ReactElement {
    const isCollapsed = collapsed.includes(category.id);
    return (
      <section
        className="chapterTreeGroup"
        key={category.id}
        data-insert-after={insertionClass(category.id, "after") || undefined}
      >
        <div
          className={
            "chapterTreeRow" +
            (state.category?.id === category.id ? " selected" : "") +
            (insideTarget(category.id) ? " dropOver" : "")
          }
          data-insert-before={
            insertionClass(category.id, "before") || undefined
          }
          draggable={!busy && !refreshing}
          onDragStart={(e) =>
            startDrag(e, { kind: "category", id: category.id })
          }
          onDragEnd={finishDrag}
          onDragOver={(e) => rowDragOver(e, "category", category.id, parentId)}
          onDrop={(e) => rowDrop(e, "category", category.id, parentId)}
          onContextMenu={(e) =>
            showContext(e, { kind: "category", categoryId: category.id })
          }
        >
          <button
            className="treeChevron"
            aria-label={isCollapsed ? tr("展开分类") : tr("收起分类")}
            aria-expanded={!isCollapsed}
            onClick={() => toggleCategory(category.id)}
          >
            {isCollapsed ? "▸" : "▾"}
          </button>
          {pending?.renaming &&
          pending.kind === "分类" &&
          pending.categoryId === category.id ? (
            <input
              className="treeInlineInput"
              ref={inlineInput}
              aria-label={tr("重命名分类")}
              value={pending.value}
              onChange={(e) => changePending(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitPending();
                } else if (e.key === "Escape") clearPending();
              }}
              onBlur={() => submitPending()}
            />
          ) : (
            <button
              className="treeName"
              draggable={!busy && !refreshing}
              onClick={() => clickCategoryName(category.id)}
              title={category.name}
            >
              {category.name}
            </button>
          )}
        </div>
        {!isCollapsed && (
          <div
            className="categoryChildren"
            onDragOver={(e) => allowDrop(e, category.id)}
            onDrop={(e) => dropInto(e, category.id)}
          >
            {pending?.kind === "分类" &&
              !pending.renaming &&
              pending.parentId === category.id &&
              renderCategoryInput()}
            {pending?.kind === "文件" &&
              !pending.renaming &&
              pending.categoryId === category.id &&
              renderFileInput()}
            {orderedEntries(
              category.children ?? [],
              category.sections,
              category.entry_order,
            ).map((entry) =>
              entry.kind === "category"
                ? renderCategory(entry.item, category.id)
                : renderFile(entry.item, category.id),
            )}
          </div>
        )}
      </section>
    );
  }
  return (
    <div
      className="chapterNavigator"
      onContextMenu={(e) => showContext(e, blankTarget())}
    >
      {heading}
      <div
        className={
          "projectTreeRoot" + (insideTarget(ROOT_ID) ? " dropOver" : "")
        }
        onDragOver={(e) => allowDrop(e, ROOT_ID)}
        onDrop={(e) => dropInto(e, ROOT_ID)}
      >
        <button
          className="projectTreeName"
          title={data.name}
          aria-pressed={state.category?.id === ROOT_ID}
          disabled={busy || refreshing}
          onContextMenu={(e) => showContext(e, { kind: "project" })}
          onClick={() => {
            setSelectedCategory(ROOT_ID);
            state.openCategory(ROOT_ID);
          }}
        >
          <span>{data.name}</span>
        </button>
        <div className="chapterTools" aria-label={tr("项目文档操作")}>
          <button
            title={tr("添加文件")}
            aria-label={tr("添加文件")}
            disabled={busy}
            onClick={() =>
              addInline("文件", selectedCategory || activeCategory.id)
            }
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2 2.5h8l3.5 3.5v7.5H2zM10 2.5V6h3.5M4.5 9h7m-3.5-3.5v7" />
            </svg>
          </button>
          <button
            title={tr("添加分类")}
            aria-label={tr("添加分类")}
            disabled={busy}
            onClick={() => addInline("分类")}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M1.5 13V3h5l2 2h6v3M2 13h5m5-4v6m-3-3h6" />
            </svg>
          </button>
          <button
            title={tr("刷新项目")}
            aria-label={tr("刷新项目")}
            disabled={busy || refreshing || !book.id}
            onClick={() => void refresh()}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M13.5 5.5A5.5 5.5 0 1 0 14 9M13.5 2.5v3h-3" />
            </svg>
          </button>
          <button
            title={allCollapsed ? tr("展开所有分类") : tr("全部收起")}
            aria-label={allCollapsed ? tr("展开所有分类") : tr("全部收起")}
            onClick={() => {
              setCollapsed(allCollapsed ? [] : allCategories.map((a) => a.id));
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2 2.5h12v11H2zM5 5.5h6M5 8h6M5 10.5h3" />
            </svg>
          </button>
        </div>
      </div>
      <div
        className="chapterTree"
        onDragOver={(e) => allowDrop(e, ROOT_ID)}
        onDrop={(e) => dropInto(e, ROOT_ID)}
      >
        {pending?.kind === "分类" &&
          !pending.renaming &&
          !pending.parentId &&
          renderCategoryInput()}
        {pending?.kind === "文件" &&
          !pending.renaming &&
          pending.root &&
          renderFileInput()}
        {orderedEntries(acts, rootSections, data.entry_order).map((entry) =>
          entry.kind === "category"
            ? renderCategory(entry.item, ROOT_ID)
            : renderFile(entry.item, ROOT_ID),
        )}
      </div>
      <div className="chapterSaveState">
        {state.failure
          ? tr("保存失败")
          : state.saving
            ? tr("保存中…")
            : tr("自动保存")}
      </div>
      {context && !busy && !refreshing && (
        <div
          className="treeContextMenu"
          role="menu"
          aria-label={tr("文件操作")}
          style={{ left: context.x, top: context.y }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <button role="menuitem" onClick={() => createFromContext("文件")}>
            {tr("新建文件")}
          </button>
          <button role="menuitem" onClick={() => createFromContext("分类")}>
            {tr("新建文件夹")}
          </button>
          {context.target.kind === "section" &&
            state.preview === context.target.sectionId && (
              <button role="menuitem" onClick={pinFromContext}>
                {tr("固定打开")}
              </button>
            )}
          <div className="treeMenuDivider" />
          <button
            role="menuitem"
            disabled={context.target.kind === "project"}
            onClick={() => cutOrCopy("cut")}
          >
            {tr("剪切")}
            <kbd>Ctrl+X</kbd>
          </button>
          <button
            role="menuitem"
            disabled={context.target.kind === "project"}
            onClick={() => cutOrCopy("copy")}
          >
            {tr("复制")}
            <kbd>Ctrl+C</kbd>
          </button>
          <button role="menuitem" disabled={!clipboard} onClick={paste}>
            {tr("粘贴")}
            <kbd>Ctrl+V</kbd>
          </button>
          <div className="treeMenuDivider" />
          <button
            role="menuitem"
            disabled={context.target.kind === "project"}
            onClick={startRename}
          >
            {tr("重命名")}
            <kbd>F2</kbd>
          </button>
          <button
            role="menuitem"
            disabled={context.target.kind === "project"}
            onClick={deleteTarget}
          >
            {tr("永久删除")}
            <kbd>Del</kbd>
          </button>
        </div>
      )}
      <ContextDismiss close={() => setContext(undefined)} />
    </div>
  );
}

function ContextDismiss({ close }: { close: () => void }) {
  useEffect(() => {
    const pointer = (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest(".treeContextMenu")) close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("mousedown", pointer);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", pointer);
      document.removeEventListener("keydown", key);
    };
  }, [close]);
  return null;
}
