import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { BacklinkIndexer } from './backlinkIndexer';

export class MarkdownEditorProvider implements vscode.CustomTextEditorProvider {
  public static readonly viewType = 'markdown.customEditor';

  constructor(private readonly context: vscode.ExtensionContext) {}

  public static register(context: vscode.ExtensionContext): vscode.Disposable {
    const provider = new MarkdownEditorProvider(context);
    return vscode.window.registerCustomEditorProvider(
      MarkdownEditorProvider.viewType,
      provider,
      {
        webviewOptions: {
          retainContextWhenHidden: true
        },
        supportsMultipleEditorsPerDocument: false
      }
    );
  }

  public async resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): Promise<void> {
    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.file(path.join(this.context.extensionPath, 'media')),
        vscode.Uri.file(path.dirname(document.uri.fsPath)),
        ...(vscode.workspace.workspaceFolders || []).map(f => f.uri)
      ]
    };

    webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview, document);

    let activeUri = document.uri;

    const updateWebview = async (targetUri: vscode.Uri = activeUri) => {
      let docText = '';
      try {
        const doc = await vscode.workspace.openTextDocument(targetUri);
        docText = doc.getText();
      } catch (err) {
        if (fs.existsSync(targetUri.fsPath)) {
          docText = fs.readFileSync(targetUri.fsPath, 'utf8');
        }
      }

      webviewPanel.webview.postMessage({
        type: 'update',
        text: docText,
        fileName: path.basename(targetUri.fsPath),
        filePath: targetUri.fsPath
      });
    };

    const changeDocumentSubscription = vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document.uri.fsPath === activeUri.fsPath) {
        updateWebview(activeUri);
      }
    });

    webviewPanel.onDidDispose(() => {
      changeDocumentSubscription.dispose();
    });

    webviewPanel.webview.onDidReceiveMessage(async message => {
      switch (message.type) {
        case 'ready':
          await updateWebview(activeUri);
          await this.sendWorkspaceTree(webviewPanel.webview, activeUri);
          break;

        case 'edit':
          await this.updateTextDocumentByUri(activeUri, message.text);
          break;

        case 'saveAttachment':
          await this.handleSaveAttachmentByUri(activeUri, webviewPanel.webview, message);
          break;

        case 'requestGraph':
          const graphData = await BacklinkIndexer.scanWorkspace(activeUri);
          webviewPanel.webview.postMessage({
            type: 'graphData',
            data: graphData
          });
          break;

        case 'requestWorkspaceTree':
          await this.sendWorkspaceTree(webviewPanel.webview, activeUri);
          break;

        case 'openFile':
          if (message.filePath) {
            const ext = path.extname(message.filePath).toLowerCase();
            if (ext === '.md' || ext === '.markdown') {
              activeUri = vscode.Uri.file(message.filePath);
              await updateWebview(activeUri);
              await this.sendWorkspaceTree(webviewPanel.webview, activeUri);
              const newGraphData = await BacklinkIndexer.scanWorkspace(activeUri);
              webviewPanel.webview.postMessage({
                type: 'graphData',
                data: newGraphData
              });
            } else {
              const uri = vscode.Uri.file(message.filePath);
              await vscode.commands.executeCommand('vscode.open', uri);
            }
          }
          break;

        case 'showInfo':
          vscode.window.showInformationMessage(message.text);
          break;

        case 'showError':
          vscode.window.showErrorMessage(message.text);
          break;
      }
    });
  }

  private async updateTextDocumentByUri(uri: vscode.Uri, text: string) {
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        uri,
        new vscode.Range(0, 0, doc.lineCount, 0),
        text
      );
      await vscode.workspace.applyEdit(edit);
    } catch (e) {
      fs.writeFileSync(uri.fsPath, text, 'utf8');
    }
  }

  private async handleSaveAttachmentByUri(
    uri: vscode.Uri,
    webview: vscode.Webview,
    message: { fileName: string; dataBase64: string; targetPosition?: number }
  ) {
    try {
      const config = vscode.workspace.getConfiguration('mdEditor');
      const folderName = config.get<string>('attachmentFolder', 'assets');
      const wikiLinkFormat = config.get<string>('wikiLinkFormat', 'markdown');

      const docDir = path.dirname(uri.fsPath);
      const assetsDir = path.join(docDir, folderName);

      if (!fs.existsSync(assetsDir)) {
        fs.mkdirSync(assetsDir, { recursive: true });
      }

      // Generate unique filename if file already exists
      let fileName = message.fileName || `attachment_${Date.now()}.png`;
      const ext = path.extname(fileName) || '.png';
      const baseName = path.basename(fileName, ext);
      let targetPath = path.join(assetsDir, fileName);
      let counter = 1;

      while (fs.existsSync(targetPath)) {
        fileName = `${baseName}_${counter}${ext}`;
        targetPath = path.join(assetsDir, fileName);
        counter++;
      }

      const buffer = Buffer.from(message.dataBase64, 'base64');
      fs.writeFileSync(targetPath, buffer);

      const relativePath = path.relative(docDir, targetPath).replace(/\\/g, '/');

      const isImage = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'].includes(ext.toLowerCase());
      let linkSnippet = '';

      if (wikiLinkFormat === 'wikilink') {
        linkSnippet = isImage ? `![[${relativePath}]]` : `[[${relativePath}]]`;
      } else {
        linkSnippet = isImage ? `![${fileName}](${relativePath})` : `[${fileName}](${relativePath})`;
      }

      vscode.window.showInformationMessage(`Attachment saved: ${relativePath}`);

      webview.postMessage({
        type: 'attachmentSaved',
        linkSnippet,
        relativePath,
        targetPath,
        fileName
      });

      // Refresh sidebar and graph
      await this.sendWorkspaceTree(webview, uri);
    } catch (err: any) {
      vscode.window.showErrorMessage(`Failed to save attachment: ${err.message}`);
    }
  }

  private async sendWorkspaceTree(webview: vscode.Webview, uri: vscode.Uri) {
    const graphData = await BacklinkIndexer.scanWorkspace(uri);
    
    // Notes list
    const notes = graphData.nodes
      .filter(n => n.type === 'note')
      .map(n => ({
        label: n.label,
        path: n.path,
        isCurrent: n.isCurrent
      }));

    // Attachments linked to this note or workspace
    const currentNoteId = uri.fsPath;
    const attachmentNodeIds = new Set(
      graphData.edges
        .filter(e => e.source === currentNoteId && e.type === 'attachment')
        .map(e => e.target)
    );

    const attachments = graphData.nodes
      .filter(n => n.type === 'attachment' && (attachmentNodeIds.has(n.id) || graphData.edges.some(e => e.target === n.id)))
      .map(n => ({
        label: n.label,
        path: n.path,
        ext: n.extension || path.extname(n.path)
      }));

    // Backlinks pointing to this note
    const backlinkSourceIds = new Set(
      graphData.edges
        .filter(e => e.target === currentNoteId && e.type === 'backlink')
        .map(e => e.source)
    );

    const backlinks = graphData.nodes
      .filter(n => backlinkSourceIds.has(n.id))
      .map(n => ({
        label: n.label,
        path: n.path
      }));

    webview.postMessage({
      type: 'workspaceTree',
      tree: {
        notes,
        attachments,
        backlinks
      }
    });
  }

  private getHtmlForWebview(webview: vscode.Webview, document: vscode.TextDocument): string {
    const scriptUri = webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media', 'editor.js')));
    const styleUri = webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media', 'editor.css')));

    // Libraries for markdown parsing & syntax highlighting
    const highlightJsCss = webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media', 'highlight.default.min.css')));

    const nonce = getNonce();

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} https: data: blob:; font-src ${webview.cspSource};">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link href="${styleUri}" rel="stylesheet" />
  <title>Nexus MD Editor</title>
</head>
<body>
  <div id="app" class="notion-app-container">
    <!-- NOTION-STYLE LEFT SIDEBAR -->
    <aside id="sidebar" class="notion-sidebar">
      <div class="sidebar-header">
        <div class="workspace-title">
          <span class="workspace-icon">📝</span>
          <span class="workspace-name">Workspace Notes</span>
        </div>
        <button id="btn-toggle-sidebar" class="icon-button" title="Toggle Sidebar">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M2 3h12v2H2V3zm0 4h12v2H2V7zm0 4h12v2H2v-2z"/></svg>
        </button>
      </div>

      <div class="sidebar-search">
        <input type="text" id="sidebar-search-input" placeholder="Quick search notes & attachments..." />
      </div>

      <div class="sidebar-content">
        <!-- NOTES LIST -->
        <div class="sidebar-section">
          <div class="section-title">
            <span class="chevron">▼</span> NOTES & PAGES
          </div>
          <ul id="list-notes" class="sidebar-list"></ul>
        </div>

        <!-- OUTLINE / TABLE OF CONTENTS -->
        <div class="sidebar-section">
          <div class="section-title">
            <span class="chevron">▼</span> OUTLINE (TOC)
          </div>
          <ul id="list-toc" class="sidebar-list"></ul>
        </div>

        <!-- BACKLINKS -->
        <div class="sidebar-section">
          <div class="section-title">
            <span class="chevron">▼</span> BACKLINKS TO THIS NOTE
          </div>
          <ul id="list-backlinks" class="sidebar-list"></ul>
        </div>

        <!-- FILE ATTACHMENTS -->
        <div class="sidebar-section">
          <div class="section-title">
            <span class="chevron">▼</span> FILE ATTACHMENTS
          </div>
          <ul id="list-attachments" class="sidebar-list"></ul>
        </div>
      </div>
    </aside>

    <!-- MAIN EDITOR / PREVIEW AREA -->
    <main class="notion-main-content">
      <!-- TOP TOOLBAR -->
      <header class="editor-topbar">
        <div class="topbar-left">
          <button id="btn-expand-sidebar" class="icon-button hidden" title="Expand Sidebar">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M2 3h12v2H2V3zm0 4h12v2H2V7zm0 4h12v2H2v-2z"/></svg>
          </button>
          <span id="document-title" class="document-title">Document.md</span>
        </div>

        <div class="topbar-actions">
          <div class="view-mode-tabs">
            <button id="tab-editor" class="tab-btn active">Editor</button>
            <button id="tab-split" class="tab-btn">Split</button>
            <button id="tab-preview" class="tab-btn">Preview</button>
            <button id="tab-graph" class="tab-btn highlight-graph">🕸️ Graph View</button>
          </div>
        </div>
      </header>

      <!-- PANELS CONTAINER -->
      <div id="panels-container" class="panels-container mode-split">
        <!-- RAW EDITOR PANEL -->
        <div id="editor-panel" class="editor-panel">
          <div id="drop-overlay" class="drop-overlay hidden">
            <div class="drop-message">
              <span class="drop-icon">📁</span>
              <span>Drop attachment file to insert</span>
            </div>
          </div>
          <textarea id="raw-textarea" class="notion-textarea" placeholder="Start writing Markdown here... Drag & drop files or paste images directly!"></textarea>
        </div>

        <!-- RENDERED PREVIEW PANEL -->
        <div id="preview-panel" class="preview-panel markdown-body">
          <!-- Rendered HTML inserted here -->
        </div>

        <!-- KNOWLEDGE GRAPH PANEL -->
        <div id="graph-panel" class="graph-panel hidden">
          <div class="graph-header">
            <h3>Knowledge & Attachment Graph</h3>
            <div class="graph-legend">
              <span class="legend-item"><span class="legend-dot current-note"></span> Current Note</span>
              <span class="legend-item"><span class="legend-dot note"></span> Note Node</span>
              <span class="legend-item"><span class="legend-dot attachment"></span> File Attachment</span>
            </div>
          </div>
          <canvas id="graph-canvas"></canvas>
        </div>
      </div>

      <!-- FOOTER STATS -->
      <footer class="editor-footer">
        <span id="stat-words">0 words</span>
        <span id="stat-chars">0 characters</span>
        <span class="footer-hint">Paste images or drag files into the editor</span>
      </footer>
    </main>
  </div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function getNonce() {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
