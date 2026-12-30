import { useDeferredValue, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { queryKeys, useApi } from '../api/client.ts';
import { parseChatFilter } from '../categories/category-filter.ts';
import { useDebouncedValue } from '../ui/use-debounced-value.ts';
import { SEARCH_DELAY_MS } from './SidebarHeader.tsx';

export function useChatSearch() {
  const api = useApi();
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const filter = parseChatFilter(deferredSearch);
  const query = useDebouncedValue(filter.text, SEARCH_DELAY_MS);
  const results = useQuery({
    queryKey: queryKeys.conversationSearch(query),
    queryFn: ({ signal }) => api.searchConversations(query, signal),
    enabled: query !== '',
    placeholderData: keepPreviousData,
  });
  return { search, setSearch, filter, query, results };
}
