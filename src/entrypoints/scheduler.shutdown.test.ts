import { spawn, type ChildProcess } from 'node:child_process';
import { describe, expect, it } from 'vitest';

function waitForExit(child: ChildProcess): Promise<{ code: number | null; signal: string | null }> {
  return new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
}

describe('scheduler.ts graceful shutdown', () => {
  it('SIGTERM → làm xong vòng hiện tại rồi thoát mã 0', async () => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/entrypoints/scheduler.ts'], {
      cwd: process.cwd(),
      // Test đọc log của tiến trình con → ép LOG_LEVEL, không kế thừa "silent" từ hook/CI
      env: { ...process.env, LOG_LEVEL: 'info' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const started = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`scheduler không khởi động kịp: ${output}`)), 10_000);
      const onData = (chunk: Buffer) => {
        output += chunk.toString('utf8');
        if (output.includes('Scheduler đã khởi động')) {
          clearTimeout(timer);
          resolve();
        }
      };
      child.stdout?.on('data', onData);
      child.stderr?.on('data', onData);
      child.once('error', reject);
    });

    try {
      await started;
      const exited = waitForExit(child);
      child.kill('SIGTERM');
      const { code } = await exited;
      expect(output).toContain('Nhận tín hiệu dừng');
      expect(output).toContain('Đã dừng scheduler an toàn.');
      expect(code).toBe(0);
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }, 15_000);
});
