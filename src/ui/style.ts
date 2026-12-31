// Styles for the HTML panel, on the theme variables Orca gives to frames.
export const css = `
*{box-sizing:border-box}
html,body{height:100%}
:root{--gmm-success:#1a7f37;--gmm-warning:#9a6700;--gmm-danger:var(--orca-destructive);--gmm-accent:var(--orca-primary)}
:root.dark{--gmm-success:#3fb950;--gmm-warning:#d29922}
body{margin:0;font:13px/1.5 var(--orca-font-sans);color:var(--orca-foreground);background:var(--orca-background)}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
button,input,select,textarea{font:inherit;color:inherit}
h1,h2,h3,p{margin:0}
a{color:var(--orca-link,var(--orca-primary));text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.muted{color:var(--orca-muted-foreground)}
.hint{font-size:11px;color:var(--orca-muted-foreground)}
.error{color:var(--gmm-danger)}
.grow{flex:1;min-width:0}
.stack{display:flex;flex-direction:column;gap:12px;min-width:0}
.stack.tight{gap:6px}
.row{display:flex;align-items:center;gap:8px;min-width:0}
.row.wrap{flex-wrap:wrap}
.row.between{justify-content:space-between}
.row.align-start{align-items:flex-start}
.content{flex:1;min-height:0;overflow:auto;padding:12px 14px 24px}
.app{height:100vh;display:flex;flex-direction:column;min-height:0}
.header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-bottom:1px solid var(--orca-border)}
.header h1{font-size:15px;font-weight:600}
.tabs{display:flex;gap:16px;padding:0 14px;border-bottom:1px solid var(--orca-border)}
.tab{height:36px;padding:0;border:0;border-radius:0;background:transparent;color:var(--orca-muted-foreground);position:relative;cursor:pointer;font-size:12px;font-weight:500}
.tab:hover,.tab[aria-selected=true]{color:var(--orca-foreground)}
.tab[aria-selected=true]::after{content:"";position:absolute;inset:auto 0 -1px;height:2px;border-radius:2px;background:var(--orca-foreground)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 10px;border:1px solid transparent;border-radius:6px;background:transparent;font-size:12px;font-weight:500;white-space:nowrap;cursor:pointer}
.btn:disabled{opacity:.5;cursor:default}
.btn.xs{height:22px;padding:0 7px;font-size:11px}
.btn.sm{height:26px;font-size:12px}
.btn.primary{background:var(--orca-primary);color:var(--orca-primary-foreground)}
.btn.outline{border-color:var(--orca-border);background:color-mix(in srgb,var(--orca-input) 20%,transparent)}
.btn.ghost{color:var(--orca-muted-foreground)}
.btn.outline:hover:enabled,.btn.ghost:hover:enabled{background:var(--orca-accent);color:var(--orca-accent-foreground)}
.btn.danger{border-color:color-mix(in srgb,var(--orca-destructive) 45%,transparent);color:var(--orca-destructive)}
.field{display:flex;flex-direction:column;gap:4px;min-width:0}
.field>span{font-size:12px;font-weight:500}
input:not([type=checkbox]),select,textarea{width:100%;padding:6px 9px;border:1px solid var(--orca-border);border-radius:6px;background:var(--orca-background);font-size:12px;outline:0}
input:not([type=checkbox]):focus,select:focus,textarea:focus{border-color:var(--orca-ring)}
textarea{resize:vertical;line-height:1.5}
select:disabled,input:disabled,textarea:disabled{opacity:.6}
.search-row{display:flex;align-items:center;gap:6px}
.search-row .field{flex:1}
.check{display:flex;align-items:flex-start;gap:8px;font-size:12px;cursor:pointer}
.check input{margin-top:2px}
.check-label{display:block}
.check .hint{display:block;margin-top:2px}
.callout{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid var(--orca-border);border-radius:8px;background:color-mix(in srgb,var(--orca-muted) 35%,transparent);font-size:12px;overflow-wrap:anywhere}
.callout.tone-danger{border-color:color-mix(in srgb,var(--gmm-danger) 45%,transparent);background:color-mix(in srgb,var(--gmm-danger) 10%,transparent)}
.callout.tone-warning{border-color:color-mix(in srgb,var(--gmm-warning) 45%,transparent)}
.callout.tone-success{border-color:color-mix(in srgb,var(--gmm-success) 45%,transparent)}
.badge{display:inline-flex;align-items:center;gap:4px;flex:none;height:20px;padding:0 8px;border:1px solid var(--orca-border);border-radius:999px;font-size:11px;font-weight:500;white-space:nowrap}
.badge.tone-success{color:var(--gmm-success);border-color:color-mix(in srgb,var(--gmm-success) 35%,transparent);background:color-mix(in srgb,var(--gmm-success) 10%,transparent)}
.badge.tone-danger{color:var(--gmm-danger);border-color:color-mix(in srgb,var(--gmm-danger) 35%,transparent);background:color-mix(in srgb,var(--gmm-danger) 10%,transparent)}
.badge.tone-warning{color:var(--gmm-warning);border-color:color-mix(in srgb,var(--gmm-warning) 35%,transparent);background:color-mix(in srgb,var(--gmm-warning) 10%,transparent)}
.badge.tone-accent{color:var(--gmm-accent);border-color:color-mix(in srgb,var(--gmm-accent) 35%,transparent);background:color-mix(in srgb,var(--gmm-accent) 10%,transparent)}
.label-chip{display:inline-flex;align-items:center;max-width:180px;height:19px;padding:0 7px;border-radius:4px;background:var(--c);color:var(--ct);font-size:10.5px;font-weight:600;line-height:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.label-chip.uncoloured{--c:var(--orca-muted);--ct:var(--orca-muted-foreground)}
.label-toggle,.label-chip-button{border:1px solid transparent;background:var(--c,var(--orca-muted));color:var(--ct,var(--orca-muted-foreground));border-radius:4px}
.label-toggle{display:inline-flex;align-items:center;max-width:180px;height:20px;padding:0 7px;font-size:10.5px;font-weight:600;line-height:1;cursor:pointer;opacity:.78}
.label-toggle:hover,.label-toggle[aria-pressed=true]{opacity:1;outline:2px solid var(--orca-ring);outline-offset:1px}
.label-chip-button{border-radius:999px;height:22px;padding:0 8px;font-size:11px}
.btn.label-chip-button{border-color:transparent;background:var(--c);color:var(--ct)}
.btn.label-chip-button:hover:enabled{background:var(--c);color:var(--ct);filter:brightness(1.08)}
.choices{display:flex;flex-wrap:wrap;gap:5px;max-height:150px;overflow:auto;padding:2px}
.chips{display:flex;flex-wrap:wrap;align-items:center;gap:5px}
.list{display:flex;flex-direction:column;border:1px solid var(--orca-border);border-radius:8px;overflow:hidden}
.list-item{display:flex;flex-direction:column;gap:5px;padding:9px 11px;border-bottom:1px solid var(--orca-border);background:var(--orca-background);cursor:pointer;text-align:left;width:100%;border-left:0;border-right:0;border-top:0}
.list-item:last-child{border-bottom:0}
.list-item:hover{background:var(--orca-accent)}
.list-item .title{font-size:13px;font-weight:500;color:var(--orca-foreground)}
.card{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:1px solid var(--orca-border);border-radius:8px}
.card h3{font-size:13px;font-weight:600}
.separator{border:0;border-top:1px solid var(--orca-border);margin:4px 0;width:100%}
.skeleton{display:flex;flex-direction:column;gap:8px;padding:8px 0}
.bone{display:block;height:12px;width:75%;border-radius:4px;background:var(--orca-muted);animation:pulse 1.4s ease-in-out infinite}
@keyframes pulse{50%{opacity:.45}}
.empty{padding:36px 16px;text-align:center}
.empty h2{font-size:14px;font-weight:600;margin-bottom:4px}
.pager{display:flex;align-items:center;justify-content:space-between;gap:8px}
.code-view{overflow:auto;max-height:320px;padding:10px;border:1px solid var(--orca-border);border-radius:6px;background:var(--orca-muted);font:12px/1.5 var(--orca-font-mono);white-space:pre-wrap;overflow-wrap:anywhere}
.md{overflow-wrap:anywhere;font-size:13px;line-height:1.55}
.md>*{margin:0 0 8px}.md>:last-child{margin-bottom:0}
.md p{white-space:pre-wrap}
.md h2,.md h3,.md h4,.md h5,.md h6{font-size:14px;font-weight:600;margin-top:12px}
.md pre{overflow:auto;padding:9px;border-radius:6px;background:var(--orca-muted);font:12px/1.5 var(--orca-font-mono)}
.md code{padding:1px 4px;border-radius:4px;background:var(--orca-muted);font:12px var(--orca-font-mono)}
.md pre code{padding:0}
.md blockquote{padding-left:12px;border-left:3px solid var(--orca-border);color:var(--orca-muted-foreground);white-space:pre-wrap}
.md ul,.md ol{padding-left:22px;margin:0 0 8px}
.md .task{display:flex;align-items:flex-start;gap:6px}
.md .task input{margin-top:3px}
.md table{border-collapse:collapse;width:100%;margin:0 0 8px;font-size:12px}
.md th,.md td{border:1px solid var(--orca-border);padding:5px 7px;text-align:left;vertical-align:top}
.md th{background:var(--orca-muted);font-weight:600}
.md hr{border:0;border-top:1px solid var(--orca-border)}
details.card>summary{cursor:pointer;font-size:12px;font-weight:500}
details.card[open]>summary{margin-bottom:6px}
@media (prefers-reduced-motion:reduce){.bone{animation:none}}
`
