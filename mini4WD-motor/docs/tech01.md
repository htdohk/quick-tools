了解。既然您完全不需要 Docker，且希望采用**最纯粹的静态网页部署（直接拷贝文件到 Nginx）**，并且依然需要保持“非技术人员能随便修改数据”的特性，我们需要对技术架构进行关键调整：

放弃服务端渲染（SSR），将框架切换为 **Vite + React (单页应用 SPA)**。
**核心魔法**：将 `motors.yaml` 放在打包的 `public` 文件夹下。这样，网页在浏览器中打开时会通过 Ajax/Fetch 去请求这个纯文本文件解析。**这意味着您把工程部署到 Nginx 后，未来只需要用记事本修改 Nginx 目录里的 `motors.yaml` 文件，刷新网页就能直接生效，完全不需要重新打包！**

以下是为您定制的纯静态 Nginx 部署版本蓝图：

```markdown
# DEVELOPMENT_BLUEPRINT.md

## 1. 核心技术栈 (Tech Stack)

*   **框架选型**: **Vite + React 18 (TypeScript)** - 最适合纯静态打包 SPA 的轻量级现代构建工具。
*   **UI / 样式**: TailwindCSS + Shadcn/UI - 提供高颜值的面板和多选过滤器。
*   **状态管理**: Zustand - 用于 ECharts 图表和马达列表之间的交互状态（Hover、筛选）联动。
*   **可视化图表**: `echarts` + `echarts-for-react` - 利用 Custom Series 绘制区间矩形矩阵，支持反转与缩放平移。
*   **数据解析**: `js-yaml` (Browser 版) - 前端通过 Fetch 请求静态资源目录下的 YAML 文件并实时解析。
*   **图标库**: Lucide-React。

## 2. 配置与环境 (Configuration)

本项目为纯静态 SPA，无需任何特殊的服务器环境变量配置。
主要的配置文件为 `vite.config.ts`，如需部署在域名的子路径（如 `www.abc.com/motor/`），只需在其中配置 `base: './'` 即可支持相对路径加载。

### 数据源格式约定 (`public/data/motors.yaml`)
必须放置在 `public` 目录下！这样打包后它会原封不动地输出到根目录。
```yaml
- id: mach-dash-pro
  name: "Mach-Dash Motor PRO (马赫冲刺)"
  category: "Dash"           
  shaftType: "Double"        
  status: "Normal"           
  allowed: "Y"               
  minRpm: 20000
  maxRpm: 24500
  minTorque: 1.3
  maxTorque: 1.8
  coverColor: "#C8102E"      
  feature: "顶级高转速马达，提速爆发力极强，适合长直线较多的立体赛道。"
```

## 3. 项目文件结构 (Project Structure)

```text
/tamiya-motor-visualizer
├── /public
│   └── /data
│       └── motors.yaml           # 核心数据源 (部署后可直接在 Nginx 目录用记事本修改)
├── /src
│   ├── App.tsx                   # 根组件，页面布局入口
│   ├── main.tsx                  # React 挂载点
│   ├── /components
│   │   ├── MotorChart.tsx        # 核心：ECharts 矩形渲染与缩放联动
│   │   ├── MotorList.tsx         # 侧边栏/底部数据视图
│   │   ├── FilterPanel.tsx       # 筛选项过滤视图
│   │   └── TooltipCard.tsx       # 悬浮的参数详情卡片
│   ├── /store
│   │   └── useMotorStore.ts      # Zustand 全局状态 (筛选条件、悬浮居留的马达 ID)
│   └── /lib
│       ├── dataProvider.ts       # 封装 fetch('/data/motors.yaml') 并调用 js-yaml 的逻辑
│       └── utils.ts              # Tailwind 样式拼接及数值换算工具
├── index.html                    # 静态入口 HTML
├── vite.config.ts                # Vite 配置文件
├── tailwind.config.ts
├── package.json
└── tsconfig.json
```

## 4. 数据/存储设计 (Data/Schema)

前端 TypeScript 定义，核心在于运行时将静态文本反序列化为以下结构：

```tsx
// src/lib/types.ts
export type MotorCategory = 'Stock' | 'Tuned' | 'Dash' | 'Ultra';
export type ShaftType = 'Single' | 'Double' | 'All';

export interface MotorItem {
  id: string;
  name: string;
  category: MotorCategory;
  shaftType: ShaftType;
  status: 'Normal' | 'Retired';
  allowed: 'Y' | 'N';
  minRpm: number;
  maxRpm: number;
  minTorque: number;
  maxTorque: number;
  coverColor: string;
  feature: string;
  tags?: string[]; // 前端清洗时动态生成（如 RPM > 20000 标记为"高速"）
}
```

## 5. 详细开发步骤 (Step-by-Step for Vibe/AI Coding)

### Phase 1: 客户端数据请求与页面框架 (Data Fetch & Layout)
1. **Prompt 建议**: "使用 Vite 搭建 React 项目。在 `src/lib/dataProvider.ts` 中编写一个异步函数 `fetchMotorsData()`：使用浏览器原生的 `fetch('/data/motors.yaml')` 获取纯文本，再使用 `js-yaml` 解析它。清洗掉 `status: 'Retired'` 的条目。并在组件加载时 `useEffect` 中完成数据拉取存入 Zustand 状态中。"
2. **Prompt 建议**: "在 `App.tsx` 中编写经典左右/上下布局（左侧 30% 放置 `FilterPanel` 和 `MotorList`，右侧占据主视觉放置 `MotorChart`）。实现全局 Loading 提示，直到 yaml 文件成功解析后再渲染子组件。"

### Phase 2: React-ECharts 二维区间矩形渲染 (ECharts Implementation)
1. **Prompt 建议**: "编写 `MotorChart.tsx` 组件，引入 `echarts-for-react`。使用 `Custom Series`：提取 `minRpm`, `maxRpm`, `minTorque`, `maxTorque` 作为矩形的边界。在 `renderItem` 方法内利用 `api.coord` API 将这些范围转为二维画布上的像素坐标，并利用马达自身的 `coverColor` 渲染半透明矩形区域 (opacity: 0.6)。"
2. **Prompt 建议**: "在 ECharts 配置中：开启 `dataZoom` 的 `inside` 模式，允许鼠标滚轮如地图般缩放平移。强制配置标签 `labelLayout: { hideOverlap: true }`，确保马达名称文字重叠时自动隐藏次要元素的文字。顶部放置一个按钮，点击后通过动态 `setOption` 对调 ECharts 中 X 轴与 Y 轴的映射字段。"

### Phase 3: 多组件状态联动与 UI 打磨 (Interactivity)
1. **Prompt 建议**: "利用 Zustand 监听 `hoveredMotorId`。当鼠标在 `MotorList` 列表项上经过时，更新状态。图表 `MotorChart` 感知到该 ID 变化后，找到对应的 Custom Series 矩形，将其填充颜色的透明度提到 1.0 (高亮)，并强制渲染标签；其余未被选中的全部降至 `0.2` 透明度 (Fade out)。"
2. **Prompt 建议**: "禁用 ECharts 默认的 Tooltip。通过捕捉 ECharts 的 DOM `onMouseMove` 事件，维护一个 XY 坐标状态。在页面层使用独立绝对定位构建 `TooltipCard.tsx`，在鼠标悬停在色块上方时呈现该马达的合规性、RPM 极值、特性等精美排版文本面板。"

## 6. 运行/部署指南 (Nginx Static Deployment)

由于选用了纯静态架构，打包产物可以直接由 Nginx 承载，极致轻量。

### 本地开发 (Local Dev)
```bash
# 全局无任何系统依赖，包含所有静态库
npm install
npm run dev
```

### 构建打包 (Build)
```bash
# 执行此命令后，项目根目录会生成一个 /dist 文件夹
npm run build
```

### Nginx 服务器部署 (Deployment)
1. 将打包好的 `/dist` 文件夹内的**所有文件**，通过 SFTP/Xftp 拷贝到您的 Linux 服务器上（例如：`/usr/share/nginx/html/motor-visualizer`）。
2. 在 Nginx 配置文件（通常为 `/etc/nginx/nginx.conf` 或 `/etc/nginx/conf.d/default.conf`）中添加或修改如下配置：

```nginx
server {
    listen       80;
    server_name  yourdomain.com; # 替换为您的域名或IP

    # 配置根目录指向您的部署文件夹
    root   /usr/share/nginx/html/motor-visualizer;
    index  index.html;

    location / {
        # 针对前端路由(SPA页面)的重要配置：如果找不到文件，统一指向 index.html
        try_files $uri $uri/ /index.html;
    }

    # 可选：对请求 YAML 静态数据的路由允许缓存，或者取消缓存确保实时更新
    location ~* \.yaml$ {
        add_header Cache-Control "no-cache, no-store, must-revalidate";
    }
}
```
3. 重启 Nginx (`systemctl restart nginx`)。

**维护优势**：未来当田宫出了新马达，您或您的朋友**不需要再执行任何代码构建**。只需使用 FTP 打开服务器上的 `/usr/share/nginx/html/motor-visualizer/data/motors.yaml` 文件，写入新的马达参数并保存。玩家在浏览器端按下 `F5` 刷新网页，新版数据图表瞬间生效。
```