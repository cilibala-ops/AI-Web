export const routes = {
  home: '/',
  funds: '/funds',
  radar: '/radar',
  etf: '/etf',
  stocks: '/stocks',
  intel: '/intel',
  notes: '/notes',
  projects: '/projects',
  lab: '/lab',
  changelog: '/changelog',
};
const pets = [
  'fly',
  'jetpack',
  'wave',
  'walk',
  'skill',
  'evolve',
  'transform',
  'luffy',
  'astro',
  'switch',
  'sleep',
  'wake',
];
const commands = [
  'help',
  'whoami',
  'neofetch',
  'ls',
  'open',
  'theme',
  'pet',
  'ping',
  'clear',
  'exit',
] as const;
type Name = (typeof commands)[number];
type Command = { name: Name; arg: string } | { error: string };

export function parseCommand(line: string): Command {
  const [name, arg = '', ...rest] = line.trim().toLowerCase().split(/\s+/);
  if (!commands.some((cmd) => cmd === name)) return { error: '未知命令，输入 help 查看帮助' };
  if (rest.length || (arg && !['open', 'theme', 'pet'].includes(name)))
    return { error: '参数过多' };
  if (name === 'open' && !Object.keys(routes).includes(arg))
    return { error: 'open ' + Object.keys(routes).join(' | ') };
  if (name === 'pet' && !pets.includes(arg)) return { error: 'pet ' + pets.join(' | ') };
  return { name: name as Name, arg };
}

export function completions(line: string, themes: string[]) {
  const prefix = line.trimStart().toLowerCase().replace(/\s+/g, ' ');
  const [name] = prefix.split(' ');
  const args =
    name === 'open' ? Object.keys(routes) : name === 'pet' ? pets : name === 'theme' ? themes : [];
  const options = args.length ? args.map((arg) => name + ' ' + arg) : [...commands];
  return options.filter((value) => value.startsWith(prefix));
}

export const help = [
  'whoami    当前身份       neofetch    观测站状态',
  'ls        站点目录       open <站点>  跳转页面',
  'theme [id]              查看或切换主题',
  'pet <luffy|astro|switch|skill|fly|wave|walk|evolve|sleep|wake> 操控桌宠',
  'ping      发送星光脉冲    clear       清屏',
  'exit      退出终端       help        命令列表',
].join('\n');
