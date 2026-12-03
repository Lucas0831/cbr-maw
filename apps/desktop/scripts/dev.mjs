import { spawn } from 'node:child_process';
import process from 'node:process';

/**
 * Electron 开发启动器。
 *
 * Electron 45 在「Wayland 会话 + Vulkan」组合下会直接崩溃
 * （GPU process isn't usable）。开发态优先保证能打开窗口，
 * 因此 Wayland 会话下切到 XWayland（--ozone-platform=x11）；
 * 其它平台/会话保持默认行为，不改变渲染后端。
 */
const args = ['.'];

// 有些环境只设置 WAYLAND_DISPLAY 而不设置 XDG_SESSION_TYPE，两者都要判断。
const wayland =
  process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY);
if (process.platform === 'linux' && wayland) {
  args.push('--ozone-platform=x11');
}
args.push(...process.argv.slice(2));

const child = spawn(process.execPath.includes('electron') ? process.execPath : 'electron', args, {
  stdio: 'inherit',
  env: { ...process.env, CBR_DEV_URL: process.env.CBR_DEV_URL ?? 'http://localhost:5173' },
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
