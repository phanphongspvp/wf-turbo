import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/modules/**/*.ts'],
    rules: {
      // ADR-001: Chặn import file nội bộ của module khác — chỉ được import qua index.ts công khai
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '../auth/*',
                '!../auth/index.js',
                '../workflow/*',
                '!../workflow/index.js',
                '../execution/*',
                '!../execution/index.js',
                '../schedule/*',
                '!../schedule/index.js',
                '../notification/*',
                '!../notification/index.js',
                '../../modules/*/*',
                '!../../modules/*/index.js',
              ],
              message:
                'ADR-001 violation: Không được import nội bộ chéo module. Chỉ import qua public interface (index.ts).',
            },
          ],
        },
      ],
    },
  },
  {
    // Clean Architecture (Bài 2): Domain của Execution phải thuần TS, không import Prisma hay Fastify
    files: ['src/modules/execution/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@prisma/client',
              message: 'Clean Architecture violation: Domain không được phụ thuộc Prisma.',
            },
            {
              name: 'fastify',
              message: 'Clean Architecture violation: Domain không được phụ thuộc Fastify.',
            },
          ],
        },
      ],
    },
  },
);
