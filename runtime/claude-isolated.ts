import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {invariant,type Role} from './types.js';
import type {Invocation} from './providers.js';

// The caller supplies an already authorized, unexpired subscription access token.
// Never serialize Invocation.env or persist a refresh token. No login/refresh is performed here.
export function isolatedClaude(home:string,prompt:string,role:Role,accessToken:string):Invocation {
  invariant(accessToken.length>0,'explicit subscription authentication required');
  const temp=join(home,'tmp');mkdirSync(temp,{recursive:true});
  const editable=role==='builder';
  return {command:'claude',supported:true,stdin:prompt,
    args:['--safe-mode','--restricted','--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--settings','{"disableAllHooks":true}',
      '--setting-sources','','--tools',editable?'Read,Edit,Write':'Read','--allowedTools',editable?'Read,Edit,Write':'Read',
      '--permission-mode','dontAsk','--permission-prompts','none','--no-session-persistence','--model','haiku','--max-budget-usd','0.05','-p','--output-format','stream-json','--verbose'],
    env:{CLAUDE_CONFIG_DIR:home,CLAUDE_CODE_OAUTH_TOKEN:accessToken,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',TEMP:temp,TMP:temp,APPDATA:home,LOCALAPPDATA:home}};
}
