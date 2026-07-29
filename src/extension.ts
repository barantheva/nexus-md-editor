import * as vscode from 'vscode';
import * as path from 'path';
import { MarkdownEditorProvider } from './markdownEditorProvider';
import { BacklinkIndexer } from './backlinkIndexer';

export function activate(context: vscode.ExtensionContext) {
  console.log('Nexus MD Editor Extension activated.');

  // Register Custom Editor Provider
  context.subscriptions.push(MarkdownEditorProvider.register(context));

  // Command to open Knowledge Graph Panel
  context.subscriptions.push(
    vscode.commands.registerCommand('nexus-md-editor.openGraph', async () => {
      const activeEditor = vscode.window.activeTextEditor;
      const currentUri = activeEditor ? activeEditor.document.uri : undefined;
      const graphData = await BacklinkIndexer.scanWorkspace(currentUri);

      const panel = vscode.window.createWebviewPanel(
        'markdownGraph',
        'Workspace Knowledge Graph',
        vscode.ViewColumn.Beside,
        {
          enableScripts: true,
          retainContextWhenHidden: true
        }
      );

      panel.webview.html = getGraphWebviewContent(graphData);

      panel.webview.onDidReceiveMessage(async message => {
        if (message.type === 'openFile' && message.filePath) {
          const uri = vscode.Uri.file(message.filePath);
          const ext = path.extname(message.filePath).toLowerCase();
          if (ext === '.md' || ext === '.markdown') {
            await vscode.commands.executeCommand('vscode.openWith', uri, MarkdownEditorProvider.viewType);
          } else {
            await vscode.commands.executeCommand('vscode.open', uri);
          }
        }
      });
    })
  );

  // Command to reopen current active text document in Nexus MD Editor
  context.subscriptions.push(
    vscode.commands.registerCommand('nexus-md-editor.openCustomEditor', async (uri?: vscode.Uri) => {
      let targetUri = uri;
      if (!targetUri) {
        const activeEditor = vscode.window.activeTextEditor;
        if (activeEditor) {
          targetUri = activeEditor.document.uri;
        }
      }
      if (targetUri) {
        await vscode.commands.executeCommand(
          'vscode.openWith',
          targetUri,
          MarkdownEditorProvider.viewType
        );
      } else {
        vscode.window.showInformationMessage('Open a Markdown file (.md) to view in Nexus MD Editor.');
      }
    })
  );
}

export function deactivate() {}

function getGraphWebviewContent(graphData: any): string {
  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Knowledge & Attachment Graph</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      overflow: hidden;
      background-color: var(--vscode-editor-background, #1e1e1e);
      color: var(--vscode-editor-foreground, #cccccc);
      font-family: var(--vscode-font-family, system-ui, sans-serif);
    }
    #graph-container {
      width: 100vw;
      height: 100vh;
      position: relative;
    }
    #legend {
      position: absolute;
      top: 16px;
      left: 16px;
      background: var(--vscode-editor-inactiveSelectionBackground, rgba(0,0,0,0.4));
      padding: 12px 16px;
      border-radius: 8px;
      backdrop-filter: blur(8px);
      font-size: 13px;
      display: flex;
      gap: 16px;
      z-index: 10;
    }
    .dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      margin-right: 6px;
    }
    .dot-note { background: #4a90e2; }
    .dot-current { background: #e67e22; }
    .dot-attachment { background: #2ecc71; }
    canvas {
      width: 100%;
      height: 100%;
      display: block;
    }
  </style>
</head>
<body>
  <div id="graph-container">
    <div id="legend">
      <span><span class="dot dot-current"></span> Current Note</span>
      <span><span class="dot dot-note"></span> Note</span>
      <span><span class="dot dot-attachment"></span> Attachment Node</span>
    </div>
    <canvas id="canvas"></canvas>
  </div>
  <script>
    const vscode = acquireVsCodeApi();
    const data = ${JSON.stringify(graphData)};
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');

    let width = canvas.width = window.innerWidth;
    let height = canvas.height = window.innerHeight;

    window.addEventListener('resize', () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    });

    // Initialize node positions
    const nodes = data.nodes.map(n => ({
      ...n,
      x: width / 2 + (Math.random() - 0.5) * 300,
      y: height / 2 + (Math.random() - 0.5) * 300,
      vx: 0,
      vy: 0,
      radius: n.isCurrent ? 14 : (n.type === 'attachment' ? 8 : 10)
    }));

    const edges = data.edges.map(e => ({
      ...e,
      sourceNode: nodes.find(n => n.id === e.source),
      targetNode: nodes.find(n => n.id === e.target)
    })).filter(e => e.sourceNode && e.targetNode);

    // Simple Force-Directed Physics Simulation
    function updatePhysics() {
      // Repulsion
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[j].x - nodes[i].x;
          const dy = nodes[j].y - nodes[i].y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          if (dist < 250) {
            const force = (250 - dist) / dist * 0.05;
            nodes[i].vx -= dx * force;
            nodes[i].vy -= dy * force;
            nodes[j].vx += dx * force;
            nodes[j].vy += dy * force;
          }
        }
      }

      // Attraction (edges)
      for (const edge of edges) {
        const dx = edge.targetNode.x - edge.sourceNode.x;
        const dy = edge.targetNode.y - edge.sourceNode.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = (dist - 100) * 0.01;
        edge.sourceNode.vx += dx / dist * force;
        edge.sourceNode.vy += dy / dist * force;
        edge.targetNode.vx -= dx / dist * force;
        edge.targetNode.vy -= dy / dist * force;
      }

      // Center gravity & dampening
      for (const node of nodes) {
        node.vx += (width / 2 - node.x) * 0.001;
        node.vy += (height / 2 - node.y) * 0.001;
        node.vx *= 0.88;
        node.vy *= 0.88;
        node.x += node.vx;
        node.y += node.vy;
      }
    }

    function render() {
      ctx.clearRect(0, 0, width, height);

      // Render edges
      for (const edge of edges) {
        ctx.beginPath();
        ctx.moveTo(edge.sourceNode.x, edge.sourceNode.y);
        ctx.lineTo(edge.targetNode.x, edge.targetNode.y);
        if (edge.type === 'attachment') {
          ctx.strokeStyle = '#2ecc7166';
          ctx.setLineDash([4, 4]);
        } else {
          ctx.strokeStyle = '#4a90e2aa';
          ctx.setLineDash([]);
        }
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Render nodes
      for (const node of nodes) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);

        if (node.isCurrent) {
          ctx.fillStyle = '#e67e22';
        } else if (node.type === 'attachment') {
          ctx.fillStyle = '#2ecc71';
        } else {
          ctx.fillStyle = '#4a90e2';
        }
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        // Node label
        ctx.fillStyle = '#e0e0e0';
        ctx.font = '12px system-ui, sans-serif';
        ctx.fillText(node.label, node.x + node.radius + 6, node.y + 4);
      }

      updatePhysics();
      requestAnimationFrame(render);
    }

    render();

    // Click handler to open node file
    canvas.addEventListener('click', (e) => {
      const rect = canvas.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;

      for (const node of nodes) {
        const dx = clickX - node.x;
        const dy = clickY - node.y;
        if (dx * dx + dy * dy <= node.radius * node.radius) {
          vscode.postMessage({ type: 'openFile', filePath: node.path });
          break;
        }
      }
    });
  </script>
</body>
</html>`;
}
