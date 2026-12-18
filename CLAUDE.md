# FlowerVideoEditAI 給 Claude 的工作規則

這個 repo 是 [HBAI-Ltd/Toonflow-app](https://github.com/HBAI-Ltd/Toonflow-app) 的分支，改成只用本機模型產生影片（Ollama、ComfyUI、Qwen3-TTS、Whisper）。本機整合都放在 `localStack/`，說明見 `localStack/readme.md`。上游的開發規範見 `AGENTS.md`，一樣要遵守。

回答使用繁體中文。這是個人使用的專案。

## 在新電腦 clone 之後（使用者照著做）

1. Clone 並進入資料夾（資料夾名稱是 `FlowerVideoEditAI`，不是 `Toonflow-app`）：

   ```powershell
   git clone https://github.com/weichenglin0215/FlowerVideoEditAI.git
   cd FlowerVideoEditAI
   ```

2. **設定提交用的信箱與名字**。這兩個設定只存在各台電腦的 repo 裡，clone 不會帶過來。沒設定的話，提交會用那台電腦的個人信箱：

   ```powershell
   git config user.email "50359857+weichenglin0215@users.noreply.github.com"
   git config user.name "開心花"
   ```

   設好後執行 `git config user.email` 確認，應該顯示上面的隱藏信箱。
3. **GitHub 登入**：第一次推送時，Windows 會跳出 Git Credential Manager 的登入視窗，用自己的 GitHub 帳號登入即可。
4. **安裝執行環境（只要改程式、不跑 Toonflow 可以跳過）**：
   - 照 `localStack/readme.md` 的「二、首次安裝」做：Ollama 模型、ComfyUI 模型、Qwen3-TTS。
   - 照「三、Toonflow 內的設定」做：把 provider、tool、skill 複製到 `data/`。
   - Ollama 模型清單在 Toonflow 設定 → 語言模型自行新增，每台電腦各自設定（不會自動同步）。
   - `data/` 和模型檔不會跟著 GitHub 同步，每台電腦要各自準備。
5. **每次開始工作前**先拉取另一台電腦推上去的修改：`git pull --ff-only origin main`。
6. 改完要同步時，跟 Claude 說「提交並推送」即可。Claude 會依本檔的規則檢查信箱、不推標籤、不提交自動產生的檔案。

## Git 與 GitHub 同步

- **這個 repo 是公開的。提交的作者信箱只能是 GitHub 隱藏信箱** `50359857+weichenglin0215@users.noreply.github.com`。
  - 每次提交前先執行 `git config user.email` 確認。
  - 若不是這個信箱（例如剛 clone 的新電腦），先設定 repo 層級的信箱：`git config user.email "50359857+weichenglin0215@users.noreply.github.com"`。
  - 不要把個人信箱寫進提交、檔案或推送內容。
- 分支：
  - 工作分支是 `main`，推到 `origin`（weichenglin0215/FlowerVideoEditAI）。
  - `master` 對應上游的 `upstream/master`。
- 遠端：
  - `upstream` 是 HBAI-Ltd/Toonflow-app，只能拉取，不能推送。
  - 新電腦 clone 後沒有 `upstream`，要合併上游時再加：

    ```powershell
    git remote add upstream https://github.com/HBAI-Ltd/Toonflow-app.git
    git remote set-url --push upstream no_push
    ```

- **永遠不要推送標籤**（不用 `git push --tags` 或 `--follow-tags`）。上游的 `v*` 標籤會觸發發布流程。
- 推送前先 `git pull --ff-only origin main`，避免覆蓋另一台電腦推上去的提交。不要 force push。
- 只有使用者要求時才提交或推送。

## 不要提交的檔案

- `apps/server/src/router.ts`、`apps/web/src/types/components.d.ts`：開發模式啟動時會重新產生，通常只差換行符號。不要提交；要合併上游前用 `git restore` 還原。
- `apps/mobile/native/.gradle/`：Android 建置快取。
- `data/`（已被 `.gitignore` 排除）：執行時設定、已安裝的 provider 與技能複本、模型。新電腦要照 `localStack/readme.md` 重新安裝與複製。

## 保持能合併上游

- 新功能放在 `localStack/`（provider、tool、skill、腳本），不要改上游程式碼。
- 目前唯一修改的上游檔案是 `apps/server/src/utils/media/provider.ts`：加了 `workspaceName` 欄位，讓輸出分到各專案資料夾。合併上游時若衝突，保留這兩行。
- 改了 `localStack/` 的 provider、tool 或 skill 後，要複製到 `data/` 對應位置才會生效，指令見 `localStack/readme.md`。
- 合併上游後，在每台電腦執行一次 `bun install` 和 `bun run dev:plugins`（重建內建節點、工具並同步到 `data/`）。`dev` 不會自動重建，不做的話 `data/` 裡的內建外掛還是舊版，可能和新版介面對不上。合併前先把 `data/settings.json` 等備份起來，上游的資料格式有時不向下相容。

## 本機環境注意事項

- Windows PowerShell 5.1 執行含中文的 `.ps1` 時，檔案要存成 UTF-8 with BOM。
- Toonflow 執行中時不要直接改 `data/settings.json`：開著的頁面會把整份舊設定存回去（單人模式沒有版本檢查）。改用 `PUT /api/settings/save`（標頭要有 `x-toonflow-workspace: 1` 和 `Origin: http://127.0.0.1:3000`），寫完請使用者重新整理所有 Toonflow 頁面。
- Toonflow provider 的 `models`、`rules` 必須是純 JSON 字面量，不能用展開、`.map` 或共用常數。
- provider 在沙箱裡執行，不能 `import`，也沒有 `FormData`、`crypto`、`process`。
- 本機語言模型的 API Key 不能留空，填任意非空字串。
- 在 Windows 用 `localStack/start.ps1` 啟動，根目錄的 `bun run dev` 不會啟動 web。
- 模型擴充（新增模型、LoRA、參考圖、自訂工作流）的說明見 `localStack/modelExtensionFaq.md`。
