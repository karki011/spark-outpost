import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CrewFile, SaveCrewFile } from '@spark-outpost/contracts';
import { ApiError } from '../api/client.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { crewFileKeys, createCrewFilesApi } from './crew-files-api.ts';

const FOLDER_FRESH_MS = 30_000;
const FOLLOW_MS = 4_000;

export function useSparkFolder(sparkId: string, enabled = true) {
  const crewFilesApi = usePlaceApi(createCrewFilesApi);
  return useQuery({
    queryKey: crewFileKeys.folder(sparkId),
    queryFn: () => crewFilesApi.folder(sparkId),
    staleTime: FOLDER_FRESH_MS,
    enabled,
  });
}

export function useFollowSparkFolder(sparkId: string, following: boolean) {
  const client = useQueryClient();
  const crewFilesApi = usePlaceApi(createCrewFilesApi);
  const folder = useQuery({
    queryKey: crewFileKeys.folder(sparkId),
    queryFn: () => crewFilesApi.folder(sparkId),
    staleTime: FOLDER_FRESH_MS,
    enabled: following,
    refetchInterval: following ? FOLLOW_MS : false,
  });
  const updated = folder.dataUpdatedAt;
  useEffect(() => {
    if (following && updated > 0) {
      void client.invalidateQueries({ queryKey: crewFileKeys.files(sparkId) });
    }
  }, [client, following, sparkId, updated]);
}

export function useCrewFile(sparkId: string, path: string, exists: boolean) {
  const crewFilesApi = usePlaceApi(createCrewFilesApi);
  return useQuery({
    queryKey: crewFileKeys.file(sparkId, path),
    queryFn: () => crewFilesApi.read(sparkId, path),
    enabled: exists,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export async function latestHash(
  crewFilesApi: ReturnType<typeof createCrewFilesApi>,
  sparkId: string,
  path: string,
): Promise<string | null> {
  try {
    return (await crewFilesApi.read(sparkId, path)).hash;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function useSaveCrewFile(sparkId: string) {
  const client = useQueryClient();
  const crewFilesApi = usePlaceApi(createCrewFilesApi);
  return useMutation({
    mutationFn: (file: SaveCrewFile) => crewFilesApi.save(sparkId, file),
    onSuccess: async (saved: CrewFile) => {
      client.setQueryData(crewFileKeys.file(sparkId, saved.path), saved);
      await client.invalidateQueries({ queryKey: crewFileKeys.folder(sparkId) });
    },
  });
}

export function useRemoveCrewFile(sparkId: string) {
  const client = useQueryClient();
  const crewFilesApi = usePlaceApi(createCrewFilesApi);
  return useMutation({
    mutationFn: (path: string) => crewFilesApi.remove(sparkId, path),
    onSuccess: () => client.invalidateQueries({ queryKey: crewFileKeys.folder(sparkId) }),
  });
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : 'The server could not be reached.';
}

export function useRenameCrewFile(sparkId: string) {
  const client = useQueryClient();
  const crewFilesApi = usePlaceApi(createCrewFilesApi);
  return useMutation({
    mutationFn: async ({ from, to, text }: { from: string; to: string; text: string }) => {
      const saved = await crewFilesApi
        .save(sparkId, { path: to, text, baseHash: null })
        .catch((error: unknown) => {
          throw new Error(`Not renamed. ${reasonOf(error)}`);
        });
      await crewFilesApi.remove(sparkId, from).catch((error: unknown) => {
        throw new Error(`Saved as ${to}, but ${from} is still there. ${reasonOf(error)}`);
      });
      return saved;
    },
    onSettled: () => client.invalidateQueries({ queryKey: crewFileKeys.folder(sparkId) }),
  });
}
