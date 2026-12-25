import { Menu, Notice, Plugin, TAbstractFile, TFolder } from "obsidian";
import { SidebarColorizer } from "./colorizer";
import { getActivePaletteColors, getAllPalettes } from "./palettes";
import { FolderColorPickerModal, SidebarColorSortSettingTab } from "./settings";
import { normalizeFolderPath, SidebarSorter } from "./sorter";
import {
  ColorPalette,
  CURRENT_CONFIG_VERSION,
  DEFAULT_SETTINGS,
  DropPosition,
  SidebarColorSortAPI,
  SidebarColorSortSettings
} from "./types";

declare global {
  interface Window {
    sidebarColorSort?: SidebarColorSortAPI;
  }
}

export default class SidebarColorSortPlugin extends Plugin {
  public settings!: SidebarColorSortSettings;
  public sorter!: SidebarSorter;
  public colorizer!: SidebarColorizer;
  public api!: SidebarColorSortAPI;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.sorter = new SidebarSorter(
      this.app,
      () => this.settings,
      () => this.saveSettings(),
      () => this.colorizer.scheduleRefresh()
    );

    this.colorizer = new SidebarColorizer(
      this.app,
      () => this.settings,
      (folder) => this.sorter.getSortedChildren(folder)
    );

    this.api = this.createPublicAPI();
    window.sidebarColorSort = this.api;

    this.addSettingTab(new SidebarColorSortSettingTab(this.app, this));

    // 等待工作区布局就绪后再挂载原型包装与 DOM 监听，并补一次短延时兜底防止延迟渲染漏着色
    this.app.workspace.onLayoutReady(() => {
      this.sorter.start();
      this.colorizer.start();
      window.setTimeout(() => {
        this.sorter.ensureAttached();
        this.colorizer.applyNow();
      }, 300);
      window.setTimeout(() => {
        this.colorizer.applyNow();
      }, 1000);
    });

    // 切换当前窗口/标签页/打开新笔记时，立即同步左侧栏“当前打开笔记”高亮提示
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.colorizer.scheduleRefresh();
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-open", () => {
        this.colorizer.scheduleRefresh();
      })
    );

    // 布局变化（如重新打开左侧文件栏、切换工作区）时重新绑定
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.sorter.ensureAttached();
        this.colorizer.attachObservers();
        this.colorizer.scheduleRefresh();
      })
    );

    // 主题明暗切换时自动重算对比度与色阶
    this.registerEvent(
      this.app.workspace.on("css-change", () => {
        this.colorizer.scheduleRefresh();
      })
    );

    // 文件库增删改名事件同步排序与配色
    this.registerEvent(
      this.app.vault.on("create", () => {
        this.colorizer.scheduleRefresh();
      })
    );

    this.registerEvent(
      this.app.vault.on("rename", (file: TAbstractFile, oldPath: string) => {
        void this.sorter.handleVaultRename(file, oldPath);
      })
    );

    this.registerEvent(
      this.app.vault.on("delete", (file: TAbstractFile) => {
        void this.sorter.handleVaultDelete(file);
      })
    );

    // 文件/文件夹右键菜单：单文件夹配色 + 快捷移动排序 + 重置排序
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
        this.populateFileContextMenu(menu, file);
      })
    );

    // 注册快捷命令面板操作
    this.registerCommands();
  }

  onunload(): void {
    this.colorizer?.stop();
    this.sorter?.stop();
    if (window.sidebarColorSort === this.api) {
      delete window.sidebarColorSort;
    }
  }

  public async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<SidebarColorSortSettings> | null;
    const savedVersion = saved?.configVersion ?? 1;
    const migratedScope =
      savedVersion < 2 &&
      (!saved?.folderRainbowScope || saved.folderRainbowScope === "auto-inherit")
        ? "every-level"
        : saved?.folderRainbowScope ?? DEFAULT_SETTINGS.folderRainbowScope;

    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(saved ?? {}),
      configVersion: CURRENT_CONFIG_VERSION,
      folderRainbowScope: migratedScope,
      customPaletteColors:
        saved?.customPaletteColors && saved.customPaletteColors.length > 0
          ? [...saved.customPaletteColors]
          : [...DEFAULT_SETTINGS.customPaletteColors],
      extraPalettes: Array.isArray(saved?.extraPalettes)
        ? [...saved.extraPalettes]
        : [],
      folderColorOverrides: { ...(saved?.folderColorOverrides ?? {}) },
      customOrder: { ...(saved?.customOrder ?? {}) }
    };

    if (saved && savedVersion < CURRENT_CONFIG_VERSION) {
      await this.saveSettings();
    }
  }

  public async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  public async saveAndRefresh(resort = false): Promise<void> {
    await this.saveSettings();
    if (resort) {
      this.sorter.ensureAttached();
      this.sorter.requestSortAll();
    }
    this.colorizer.applyNow();
  }

  private populateFileContextMenu(menu: Menu, file: TAbstractFile): void {
    const isFolder = file instanceof TFolder;

    if (isFolder) {
      const folderKey = normalizeFolderPath(file.path);
      const currentOverride = this.settings.folderColorOverrides[folderKey];

      menu.addSeparator();
      menu.addItem((item) => {
        item
          .setTitle("设置文件夹颜色…")
          .setIcon("palette")
          .onClick(() => {
            const presets = getActivePaletteColors(this.settings);
            new FolderColorPickerModal(
              this.app,
              file.path,
              currentOverride ?? presets[0] ?? "#7C8A97",
              presets,
              async (pickedHex) => {
                if (pickedHex) {
                  await this.api.setFolderColor(file.path, pickedHex);
                } else {
                  await this.api.clearFolderColor(file.path);
                }
              }
            ).open();
          });
      });

      if (currentOverride) {
        menu.addItem((item) => {
          item
            .setTitle("恢复此文件夹默认配色")
            .setIcon("rotate-ccw")
            .onClick(async () => {
              await this.api.clearFolderColor(file.path);
              new Notice(`已恢复「${file.name}」默认配色`);
            });
        });
      }

      if (this.settings.customOrder[folderKey]?.length) {
        menu.addItem((item) => {
          item
            .setTitle("重置此文件夹内自定义排序")
            .setIcon("arrow-up-down")
            .onClick(async () => {
              await this.sorter.resetFolderOrder(folderKey);
              new Notice(`已重置「${file.name}」内部排序`);
            });
        });
      }
    }

    if (this.settings.enableCustomSort) {
      menu.addSeparator();
      menu.addItem((item) => {
        item
          .setTitle("排序：上移一位")
          .setIcon("arrow-up")
          .onClick(async () => {
            await this.sorter.shiftItemInParent(file, "up");
          });
      });
      menu.addItem((item) => {
        item
          .setTitle("排序：下移一位")
          .setIcon("arrow-down")
          .onClick(async () => {
            await this.sorter.shiftItemInParent(file, "down");
          });
      });
      menu.addItem((item) => {
        item
          .setTitle("排序：置顶到最前")
          .setIcon("chevrons-up")
          .onClick(async () => {
            await this.sorter.shiftItemInParent(file, "top");
          });
      });
      menu.addItem((item) => {
        item
          .setTitle("排序：移到末尾")
          .setIcon("chevrons-down")
          .onClick(async () => {
            await this.sorter.shiftItemInParent(file, "bottom");
          });
      });
    }
  }

  private registerCommands(): void {
    this.addCommand({
      id: "cycle-palette",
      name: "切换下一个左侧栏配色方案",
      callback: async () => {
        const palettes = getAllPalettes(this.settings);
        const idx = palettes.findIndex((p) => p.id === this.settings.paletteId);
        const next = palettes[(idx + 1) % palettes.length];
        await this.api.setPalette(next.id);
        new Notice(`已切换配色方案：${next.name}`);
      }
    });

    this.addCommand({
      id: "toggle-colors",
      name: "开启/关闭左侧栏多彩着色",
      callback: async () => {
        this.settings.enableColors = !this.settings.enableColors;
        await this.saveAndRefresh();
        new Notice(this.settings.enableColors ? "已开启左侧栏多彩着色" : "已关闭左侧栏多彩着色");
      }
    });

    this.addCommand({
      id: "toggle-custom-sort",
      name: "开启/关闭左侧栏拖拽自定义排序",
      callback: async () => {
        this.settings.enableCustomSort = !this.settings.enableCustomSort;
        await this.saveAndRefresh(true);
        new Notice(
          this.settings.enableCustomSort ? "已开启自定义拖拽排序" : "已切换回默认排序"
        );
      }
    });

    this.addCommand({
      id: "refresh-sidebar",
      name: "立即刷新左侧栏配色与排序",
      callback: () => {
        this.api.refresh();
        new Notice("已刷新左侧栏配色与排序");
      }
    });
  }

  /**
   * 面向外部脚本、插件或后续二次开发的公开稳定 API
   */
  private createPublicAPI(): SidebarColorSortAPI {
    return {
      version: this.manifest.version,

      getSettings: () => JSON.parse(JSON.stringify(this.settings)),

      updateSettings: async (partial: Partial<SidebarColorSortSettings>) => {
        this.settings = {
          ...this.settings,
          ...partial
        };
        await this.saveAndRefresh(true);
      },

      listPalettes: () => getAllPalettes(this.settings),

      setPalette: async (paletteId: string) => {
        const exists = getAllPalettes(this.settings).some((p) => p.id === paletteId);
        if (!exists) {
          throw new Error(`未找到配色方案 ID: ${paletteId}`);
        }
        this.settings.paletteId = paletteId;
        await this.saveAndRefresh();
      },

      addCustomPalette: async (palette: ColorPalette) => {
        const filtered = this.settings.extraPalettes.filter((p) => p.id !== palette.id);
        filtered.push(palette);
        this.settings.extraPalettes = filtered;
        await this.saveAndRefresh();
      },

      setFolderColor: async (folderPath: string, hexColor: string) => {
        const key = normalizeFolderPath(folderPath);
        if (!key) return;
        this.settings.folderColorOverrides[key] = hexColor;
        await this.saveAndRefresh();
      },

      clearFolderColor: async (folderPath: string) => {
        const key = normalizeFolderPath(folderPath);
        delete this.settings.folderColorOverrides[key];
        await this.saveAndRefresh();
      },

      getFolderOrder: (parentPath = "") => this.sorter.getFolderOrder(parentPath),

      setFolderOrder: async (parentPath: string, orderedNames: string[]) => {
        await this.sorter.setFolderOrder(parentPath, orderedNames);
      },

      resetFolderOrder: async (parentPath?: string) => {
        await this.sorter.resetFolderOrder(parentPath);
      },

      moveItem: async (
        sourcePath: string,
        targetPath: string,
        position: DropPosition
      ) => this.sorter.moveItem(sourcePath, targetPath, position),

      refresh: () => {
        this.sorter.ensureAttached();
        this.sorter.requestSortAll();
        this.colorizer.applyNow();
      }
    };
  }
}
