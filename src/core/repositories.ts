import type { Item, TaskInput } from './models';

/** 항목 저장소 인터페이스. 구현체는 src/db에 둔다. */
export interface ItemRepository {
  list(): Promise<Item[]>;
  get(id: string): Promise<Item | null>;
  createTask(input: TaskInput): Promise<Item>;
  /** 없는 ID면 null을 돌려준다. */
  updateTask(id: string, input: TaskInput): Promise<Item | null>;
  setDone(id: string, done: boolean): Promise<void>;
  delete(id: string): Promise<void>;
}
