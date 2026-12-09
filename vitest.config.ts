import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Integration test dùng chung 1 DB và worker lấy job PENDING bất kỳ → chạy tuần tự từng file để không giành job của nhau
    fileParallelism: false,
  },
});
