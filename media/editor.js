(function () {
  const vscode = acquireVsCodeApi();

  // State
  let currentText = '';
  let activeMode = 'split'; // editor | split | preview | graph
  let currentFileName = '';
  let currentFilePath = '';
  let workspaceTreeData = { notes: [], attachments: [], backlinks: [] };
  let graphDataCache = null;

  // DOM Elements
  const sidebar = document.getElementById('sidebar');
  const btnToggleSidebar = document.getElementById('btn-toggle-sidebar');
  const btnExpandSidebar = document.getElementById('btn-expand-sidebar');
  const searchInput = document.getElementById('sidebar-search-input');
  const listNotes = document.getElementById('list-notes');
  const listToc = document.getElementById('list-toc');
  const listBacklinks = document.getElementById('list-backlinks');
  const listAttachments = document.getElementById('list-attachments');

  const docTitle = document.getElementById('document-title');
  const tabEditor = document.getElementById('tab-editor');
  const tabSplit = document.getElementById('tab-split');
  const tabPreview = document.getElementById('tab-preview');
  const tabGraph = document.getElementById('tab-graph');
  const panelsContainer = document.getElementById('panels-container');
  const rawTextarea = document.getElementById('raw-textarea');
  const previewPanel = document.getElementById('preview-panel');
  const graphPanel = document.getElementById('graph-panel');
  const dropOverlay = document.getElementById('drop-overlay');

  const statWords = document.getElementById('stat-words');
  const statChars = document.getElementById('stat-chars');

  // Canvas Graph
  const graphCanvas = document.getElementById('graph-canvas');
  const ctx = graphCanvas.getContext('2d');
  let graphNodes = [];
  let graphEdges = [];
  let animationFrameId = null;

  // =========================================================================
  // INITIALIZATION & COMMUNICATION
  // =========================================================================
  vscode.postMessage({ type: 'ready' });

  window.addEventListener('message', event => {
    const message = event.data;
    switch (message.type) {
      case 'update':
        const isFileChange = currentFilePath !== message.filePath;
        currentText = message.text || '';
        currentFileName = message.fileName || '';
        currentFilePath = message.filePath || '';
        docTitle.textContent = currentFileName;

        if (isFileChange || document.activeElement !== rawTextarea) {
          rawTextarea.value = currentText;
        }

        renderMarkdown();
        updateStats();
        updateTOC();

        if (isFileChange) {
          previewPanel.scrollTop = 0;
          rawTextarea.scrollTop = 0;
        }
        break;

      case 'workspaceTree':
        workspaceTreeData = message.tree || { notes: [], attachments: [], backlinks: [] };
        renderSidebarTree();
        break;

      case 'graphData':
        graphDataCache = message.data;
        initGraph(message.data);
        break;

      case 'attachmentSaved':
        if (message.linkSnippet) {
          insertTextAtCursor(message.linkSnippet + '\n');
        }
        break;
    }
  });

  // =========================================================================
  // NOTION-STYLE LEFT SIDEBAR CONTROLLER
  // =========================================================================
  btnToggleSidebar.addEventListener('click', () => {
    sidebar.classList.add('collapsed');
    btnExpandSidebar.classList.remove('hidden');
  });

  btnExpandSidebar.addEventListener('click', () => {
    sidebar.classList.remove('collapsed');
    btnExpandSidebar.classList.add('hidden');
  });

  searchInput.addEventListener('input', () => {
    renderSidebarTree();
  });

  function renderSidebarTree() {
    const filter = searchInput.value.toLowerCase().trim();

    // Notes List
    listNotes.innerHTML = '';
    const filteredNotes = workspaceTreeData.notes.filter(n => n.label.toLowerCase().includes(filter));
    if (filteredNotes.length === 0) {
      listNotes.innerHTML = `<li class="sidebar-item" style="opacity:0.5;">No notes found</li>`;
    } else {
      filteredNotes.forEach(n => {
        const li = document.createElement('li');
        li.className = `sidebar-item ${n.isCurrent ? 'active' : ''}`;
        li.innerHTML = `<span class="item-icon">📄</span><span class="item-text">${escapeHtml(n.label)}</span>`;
        li.addEventListener('click', () => {
          vscode.postMessage({ type: 'openFile', filePath: n.path });
        });
        listNotes.appendChild(li);
      });
    }

    // Backlinks List
    listBacklinks.innerHTML = '';
    const filteredBacklinks = workspaceTreeData.backlinks.filter(b => b.label.toLowerCase().includes(filter));
    if (filteredBacklinks.length === 0) {
      listBacklinks.innerHTML = `<li class="sidebar-item" style="opacity:0.5;">No incoming backlinks</li>`;
    } else {
      filteredBacklinks.forEach(b => {
        const li = document.createElement('li');
        li.className = 'sidebar-item';
        li.innerHTML = `<span class="item-icon">🔗</span><span class="item-text">${escapeHtml(b.label)}</span>`;
        li.addEventListener('click', () => {
          vscode.postMessage({ type: 'openFile', filePath: b.path });
        });
        listBacklinks.appendChild(li);
      });
    }

    // Attachments List
    listAttachments.innerHTML = '';
    const filteredAttachments = workspaceTreeData.attachments.filter(a => a.label.toLowerCase().includes(filter));
    if (filteredAttachments.length === 0) {
      listAttachments.innerHTML = `<li class="sidebar-item" style="opacity:0.5;">No attachments</li>`;
    } else {
      filteredAttachments.forEach(a => {
        const li = document.createElement('li');
        li.className = 'sidebar-item';
        const isImg = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'].some(ext => a.label.toLowerCase().endsWith(ext));
        const icon = isImg ? '🖼️' : '📎';
        li.innerHTML = `<span class="item-icon">${icon}</span><span class="item-text">${escapeHtml(a.label)}</span>`;
        li.addEventListener('click', () => {
          vscode.postMessage({ type: 'openFile', filePath: a.path });
        });
        listAttachments.appendChild(li);
      });
    }
  }

  function updateTOC() {
    listToc.innerHTML = '';
    const headingRegex = /^(#{1,6})\s+(.+)$/gm;
    let match;
    const headings = [];

    while ((match = headingRegex.exec(currentText)) !== null) {
      headings.push({
        level: match[1].length,
        text: match[2].trim()
      });
    }

    if (headings.length === 0) {
      listToc.innerHTML = `<li class="sidebar-item" style="opacity:0.5;">No headings found</li>`;
      return;
    }

    headings.forEach(h => {
      const li = document.createElement('li');
      li.className = 'sidebar-item';
      const indent = (h.level - 1) * 10;
      li.style.paddingLeft = `${14 + indent}px`;
      li.innerHTML = `<span class="item-icon" style="font-size:10px;">#${h.level}</span><span class="item-text">${escapeHtml(h.text)}</span>`;
      li.addEventListener('click', () => {
        // Jump to preview heading or editor line
        setMode('preview');
        const headingElems = previewPanel.querySelectorAll('h1, h2, h3, h4, h5, h6');
        for (const el of headingElems) {
          if (el.textContent.trim() === h.text) {
            el.scrollIntoView({ behavior: 'smooth' });
            break;
          }
        }
      });
      listToc.appendChild(li);
    });
  }

  // Collapsible section headers in sidebar
  document.querySelectorAll('.section-title').forEach(title => {
    title.addEventListener('click', () => {
      const list = title.nextElementSibling;
      const chevron = title.querySelector('.chevron');
      if (list.style.display === 'none') {
        list.style.display = 'block';
        if (chevron) chevron.textContent = '▼';
      } else {
        list.style.display = 'none';
        if (chevron) chevron.textContent = '▶';
      }
    });
  });

  // =========================================================================
  // VIEW MODE SWITCHER
  // =========================================================================
  function setMode(mode) {
    activeMode = mode;
    [tabEditor, tabSplit, tabPreview, tabGraph].forEach(btn => btn.classList.remove('active'));
    panelsContainer.className = `panels-container mode-${mode}`;

    if (mode === 'editor') tabEditor.classList.add('active');
    if (mode === 'split') tabSplit.classList.add('active');
    if (mode === 'preview') tabPreview.classList.add('active');
    if (mode === 'graph') {
      tabGraph.classList.add('active');
      vscode.postMessage({ type: 'requestGraph' });
    }
  }

  tabEditor.addEventListener('click', () => setMode('editor'));
  tabSplit.addEventListener('click', () => setMode('split'));
  tabPreview.addEventListener('click', () => setMode('preview'));
  tabGraph.addEventListener('click', () => setMode('graph'));

  // =========================================================================
  // EDITOR TEXTAREA HANDLERS & SYNCHRONIZATION
  // =========================================================================
  rawTextarea.addEventListener('input', () => {
    currentText = rawTextarea.value;
    vscode.postMessage({ type: 'edit', text: currentText });
    renderMarkdown();
    updateStats();
    updateTOC();
  });

  function insertTextAtCursor(snippet) {
    const start = rawTextarea.selectionStart;
    const end = rawTextarea.selectionEnd;
    const text = rawTextarea.value;
    rawTextarea.value = text.substring(0, start) + snippet + text.substring(end);
    rawTextarea.selectionStart = rawTextarea.selectionEnd = start + snippet.length;

    currentText = rawTextarea.value;
    vscode.postMessage({ type: 'edit', text: currentText });
    renderMarkdown();
    updateStats();
  }

  function updateStats() {
    const chars = currentText.length;
    const words = currentText.trim() ? currentText.trim().split(/\s+/).length : 0;
    statWords.textContent = `${words} words`;
    statChars.textContent = `${chars} characters`;
  }

  // Sync scroll between textarea and preview in split mode
  rawTextarea.addEventListener('scroll', () => {
    if (activeMode === 'split') {
      const percentage = rawTextarea.scrollTop / (rawTextarea.scrollHeight - rawTextarea.clientHeight);
      previewPanel.scrollTop = percentage * (previewPanel.scrollHeight - previewPanel.clientHeight);
    }
  });

  // =========================================================================
  // PASTE & DROP FILE ATTACHMENTS
  // =========================================================================
  rawTextarea.addEventListener('paste', e => {
    const items = (e.clipboardData || e.originalEvent.clipboardData).items;
    for (const item of items) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          saveFileAttachment(file);
          return;
        }
      }
    }
  });

  // Drag & drop file handler
  ['dragenter', 'dragover'].forEach(eventName => {
    rawTextarea.addEventListener(eventName, e => {
      e.preventDefault();
      e.stopPropagation();
      dropOverlay.classList.remove('hidden');
    });
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropOverlay.addEventListener(eventName, e => {
      e.preventDefault();
      e.stopPropagation();
      dropOverlay.classList.add('hidden');
    });
  });

  dropOverlay.addEventListener('drop', e => {
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      for (let i = 0; i < files.length; i++) {
        saveFileAttachment(files[i]);
      }
    }
  });

  function saveFileAttachment(file) {
    const reader = new FileReader();
    reader.onload = function (evt) {
      const base64 = evt.target.result.split(',')[1];
      vscode.postMessage({
        type: 'saveAttachment',
        fileName: file.name,
        dataBase64: base64
      });
    };
    reader.readAsDataURL(file);
  }

  // =========================================================================
  // MARKDOWN RENDERER & SYNTAX HIGHLIGHTER
  // =========================================================================
  function renderMarkdown() {
    let html = escapeHtml(currentText);

    // 1. Fenced Code Blocks with Syntax Highlighting
    html = html.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (match, lang, code) => {
      const highlighted = highlightCode(code, lang);
      return `<pre><code class="hljs ${lang}">${highlighted}</code></pre>`;
    });

    // 2. Inline Code
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

    // 3. Headings
    html = html.replace(/^###### (.*$)/gim, '<h6>$1</h6>');
    html = html.replace(/^##### (.*$)/gim, '<h5>$1</h5>');
    html = html.replace(/^#### (.*$)/gim, '<h4>$1</h4>');
    html = html.replace(/^### (.*$)/gim, '<h3>$1</h3>');
    html = html.replace(/^## (.*$)/gim, '<h2>$1</h2>');
    html = html.replace(/^# (.*$)/gim, '<h1>$1</h1>');

    // 4. Blockquotes
    html = html.replace(/^\> (.*$)/gim, '<blockquote>$1</blockquote>');

    // 5. Images / Media Embeds
    html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />');
    html = html.replace(/!\[\[(.*?)\]\]/g, (match, p1) => {
      const ext = p1.substring(p1.lastIndexOf('.')).toLowerCase();
      if (['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'].includes(ext)) {
        return `<img src="${p1}" alt="${p1}" />`;
      }
      return `<a class="wikilink">![[${p1}]]</a>`;
    });

    // 6. Wikilinks [[NoteName]]
    html = html.replace(/\[\[(.*?)\]\]/g, (match, p1) => {
      const parts = p1.split('|');
      const target = parts[0];
      const label = parts[1] || target;
      return `<a class="wikilink" data-target="${escapeHtml(target)}">[[${escapeHtml(label)}]]</a>`;
    });

    // 7. Markdown Standard Links
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>');

    // 8. Bold & Italic
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // 9. Paragraphs / Line Breaks
    html = html.replace(/\n\n/g, '</p><p>');
    html = `<p>${html}</p>`;

    previewPanel.innerHTML = html;

    // Attach click listeners to wikilinks inside preview
    previewPanel.querySelectorAll('.wikilink').forEach(link => {
      link.addEventListener('click', () => {
        const target = link.getAttribute('data-target');
        if (target) {
          const targetLower = target.toLowerCase();
          const targetNote = workspaceTreeData.notes.find(n => {
            const lbl = n.label.toLowerCase();
            return lbl === targetLower || lbl === targetLower + '.md' || n.path.toLowerCase().endsWith('/' + targetLower) || n.path.toLowerCase().endsWith('/' + targetLower + '.md');
          });
          if (targetNote) {
            vscode.postMessage({ type: 'openFile', filePath: targetNote.path });
          } else {
            vscode.postMessage({ type: 'showInfo', text: `Opening note wikilink: [[${target}]]` });
          }
        }
      });
    });
  }

  function highlightCode(code, lang) {
    // Lightweight syntax highlighter for JavaScript, Python, CSS, HTML, Bash, C++
    let str = code;

    // Keywords
    const keywords = ['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'import', 'export', 'from', 'class', 'def', 'async', 'await', 'try', 'catch', 'public', 'private'];
    const kwRegex = new RegExp(`\\b(${keywords.join('|')})\\b`, 'g');
    str = str.replace(kwRegex, '<span class="hljs-keyword">$1</span>');

    // Strings
    str = str.replace(/(".*?"|'.*?'|`[\s\S]*?`)/g, '<span class="hljs-string">$1</span>');

    // Comments
    str = str.replace(/(\/\/.*$|\/\*[\s\S]*?\*\/|#.*$)/gm, '<span class="hljs-comment">$1</span>');

    // Numbers
    str = str.replace(/\b(\d+)\b/g, '<span class="hljs-number">$1</span>');

    return str;
  }

  // =========================================================================
  // INTERACTIVE FORCE GRAPH
  // =========================================================================
  function initGraph(data) {
    if (!data || !data.nodes) return;

    let width = graphCanvas.width = graphCanvas.parentElement.clientWidth || 800;
    let height = graphCanvas.height = graphCanvas.parentElement.clientHeight || 500;

    graphNodes = data.nodes.map(n => ({
      ...n,
      x: width / 2 + (Math.random() - 0.5) * 300,
      y: height / 2 + (Math.random() - 0.5) * 300,
      vx: 0,
      vy: 0,
      radius: n.isCurrent ? 14 : (n.type === 'attachment' ? 8 : 10)
    }));

    graphEdges = data.edges.map(e => ({
      ...e,
      sourceNode: graphNodes.find(n => n.id === e.source),
      targetNode: graphNodes.find(n => n.id === e.target)
    })).filter(e => e.sourceNode && e.targetNode);

    if (animationFrameId) cancelAnimationFrame(animationFrameId);

    function step() {
      // Repulsion
      for (let i = 0; i < graphNodes.length; i++) {
        for (let j = i + 1; j < graphNodes.length; j++) {
          const dx = graphNodes[j].x - graphNodes[i].x;
          const dy = graphNodes[j].y - graphNodes[i].y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          if (dist < 220) {
            const force = (220 - dist) / dist * 0.05;
            graphNodes[i].vx -= dx * force;
            graphNodes[i].vy -= dy * force;
            graphNodes[j].vx += dx * force;
            graphNodes[j].vy += dy * force;
          }
        }
      }

      // Edge Attraction
      for (const edge of graphEdges) {
        const dx = edge.targetNode.x - edge.sourceNode.x;
        const dy = edge.targetNode.y - edge.sourceNode.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = (dist - 100) * 0.01;
        edge.sourceNode.vx += dx / dist * force;
        edge.sourceNode.vy += dy / dist * force;
        edge.targetNode.vx -= dx / dist * force;
        edge.targetNode.vy -= dy / dist * force;
      }

      // Gravity & Dampening
      for (const node of graphNodes) {
        node.vx += (width / 2 - node.x) * 0.001;
        node.vy += (height / 2 - node.y) * 0.001;
        node.vx *= 0.88;
        node.vy *= 0.88;
        node.x += node.vx;
        node.y += node.vy;
      }

      // Draw
      ctx.clearRect(0, 0, width, height);

      // Edges
      for (const edge of graphEdges) {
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

      // Nodes
      for (const node of graphNodes) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        if (node.isCurrent) ctx.fillStyle = '#e67e22';
        else if (node.type === 'attachment') ctx.fillStyle = '#2ecc71';
        else ctx.fillStyle = '#4a90e2';

        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.fillStyle = '#e0e0e0';
        ctx.font = '12px system-ui, sans-serif';
        ctx.fillText(node.label, node.x + node.radius + 6, node.y + 4);
      }

      animationFrameId = requestAnimationFrame(step);
    }

    step();
  }

  graphCanvas.addEventListener('click', e => {
    const rect = graphCanvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    for (const node of graphNodes) {
      const dx = clickX - node.x;
      const dy = clickY - node.y;
      if (dx * dx + dy * dy <= node.radius * node.radius) {
        vscode.postMessage({ type: 'openFile', filePath: node.path });
        break;
      }
    }
  });

  // Utilities
  function escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
})();
