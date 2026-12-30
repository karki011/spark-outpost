import { queryOptions } from '@tanstack/react-query';
import { createSetupApi } from '../api/setup.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

export const fullDiskAccessQuery = queryOptions({
  queryKey: ['full-disk-access'] as const,
  queryFn: apiFor(LOCAL_CONNECTION, createSetupApi).fullDiskAccess,
  refetchOnWindowFocus: true,
});
