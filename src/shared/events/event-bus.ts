import { EventEmitter } from 'node:events';
import { logger } from '../logger/logger.js';

// Hạ tầng Event Bus thuần kỹ thuật (V1 in-process). Không định nghĩa nghiệp vụ tại đây.
export class EventBus {
  private readonly emitter = new EventEmitter();

  emit<T>(eventName: string, payload: T): void {
    this.emitter.emit(eventName, payload);
  }

  on<T>(eventName: string, handler: (payload: T) => void | Promise<void>): void {
    this.emitter.on(eventName, (payload: T) => {
      Promise.resolve(handler(payload)).catch((err) => {
        logger.error({ err, eventName }, 'EventBus: lỗi khi xử lý event');
      });
    });
  }
}

export const eventBus = new EventBus();
