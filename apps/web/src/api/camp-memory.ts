import {
  addCampMemoryResponseSchema,
  campBriefingSchema,
  campMemoryListSchema,
  editCampMemoryResponseSchema,
  type AddCampMemoryRequest,
  type CampFoundChoice,
  type EditCampMemoryRequest,
} from '@spark-outpost/contracts';
import { request } from './client.ts';

const path = '/memory/camps';
const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const campListKey = ['camp-memory', 'list'] as const;
export const campBriefingKey = (campId: string) => ['camp-memory', 'briefing', campId] as const;

export const campMemoryApi = {
  list: () => request(campMemoryListSchema, path),
  briefing: (campId: string) => request(campBriefingSchema, `${path}/${campId}`),
  add: (campId: string, line: AddCampMemoryRequest) =>
    request(addCampMemoryResponseSchema, `${path}/${campId}/lines`, json('POST', line)),
  edit: (campId: string, lineId: string, change: EditCampMemoryRequest) =>
    request(
      editCampMemoryResponseSchema,
      `${path}/${campId}/lines/${lineId}`,
      json('PATCH', change),
    ),
  remove: (campId: string, lineId: string) =>
    request(campBriefingSchema, `${path}/${campId}/lines/${lineId}`, { method: 'DELETE' }),
  choose: (campId: string, choice: CampFoundChoice) =>
    request(campBriefingSchema, `${path}/${campId}/found`, json('POST', choice)),
};
