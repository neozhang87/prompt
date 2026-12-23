import { useState } from "react";
import { AgentPanel } from "../features/generation/AgentPanel";
import { MemoryRouter, useMatch, useNavigate } from "react-router-dom";
import type { Project } from "@studio/ipc-client";
import { useBook } from "../features/project/useBook";
import { useProjects } from "../features/project/useProjects";
import { ProjectEditor } from "../features/project/ProjectEditor";
import type { Startup } from "../features/generation/useModel";
import { useGeneration } from "../features/generation/useGeneration";
import { Dashboard } from "../pages/dashboard/Dashboard";
import { Workbench } from "../pages/workbench/Workbench";
import { useLayout } from "../pages/workbench/useLayout";
import { TitleBar } from "./TitleBar";
import { useWindowLifecycle } from "./useWindowLifecycle";

export function App({
  startup,
  mode,
}: {
  startup?: Startup;
  mode?: "launcher" | "editor";
}) {
  const activeMode = mode ?? "launcher";
  return (
    <MemoryRouter
      initialEntries={[activeMode === "launcher" ? "/" : "/workbench"]}
    >
      <Studio startup={startup} mode={activeMode} />
    </MemoryRouter>
  );
}

function Studio({
  startup,
  mode,
}: {
  startup?: Startup;
  mode: "launcher" | "editor";
}) {
  const navigate = useNavigate();
  const home = !!useMatch("/");
  const state = useBook();
  const { book, page, tabs } = state;
  const layout = useLayout(book?.id, page.id);
  const [roleSelection, setRoleSelection] = useState<{
    projectId: string;
    id: string;
  }>();
  const selectedRole =
    book?.characters?.find(
      (c) => roleSelection?.projectId === book.id && c.id === roleSelection.id,
    ) ?? book?.characters?.[0];
  // 角色页保留后台的故事或分类选择，工具栏只响应当前可见的编辑器。
  const categoryVisible =
    layout.sidebar !== "characters" &&
    layout.sidebar !== "rules" &&
    !!state.category;
  const empty =
    layout.sidebar === "rules" ||
    layout.sidebar === "characters" ||
    (!!book && (!tabs.length || categoryVisible));
  const generation = useGeneration(
    state,
    empty,
    layout.setLanguage,
    startup,
    layout.language,
  );
  useWindowLifecycle(generation.stage, state.flush, generation.setError);

  function enter(project?: Project) {
    generation.setError("");
    state.open(project);
    navigate("/workbench", { replace: true });
  }
  const projects = useProjects(home, enter, mode);
  function openSettings() {
    if (book) projects.manage(book, "全局设定");
    else projects.create();
  }
  function openResources() {
    if (book && !generation.projectBusy) projects.manage(book, "资源库");
  }

  function importResources(files?: File[]) {
    if (!book || generation.busy || projects.dialog) return;
    generation.setError("");
    void state
      .importResources(files)
      .catch((error) => generation.setError(String(error)));
  }

  return (
    <>
      <TitleBar
        home={home}
        empty={empty}
        layout={layout}
        generation={generation}
      />
      <div className="studioBody">
        {home && <Dashboard {...projects.dashboard} />}
        {projects.dialog && <ProjectEditor {...projects.dialog} />}
        <Workbench
          selectedRole={selectedRole}
          onSelectRole={(id) => {
            if (book) setRoleSelection({ projectId: book.id, id });
          }}
          home={home}
          folder={startup ? projects.folder : undefined}
          state={state}
          layout={layout}
          generation={generation}
          openSettings={openSettings}
          openResources={openResources}
          importResources={importResources}
        />
        <AgentPanel
          open={layout.showAgent}
          close={() => layout.setShowAgent(false)}
          state={state}
          home={home}
          role={
            !home && layout.sidebar === "characters" ? selectedRole : undefined
          }
          category={!home && categoryVisible ? state.category : undefined}
          empty={home || empty}
          ready={!!generation.model && !generation.loading}
          busy={generation.busy}
          loading={generation.loading}
          modelError={generation.error}
          chooseModel={() => void generation.load()}
        />
      </div>
    </>
  );
}
