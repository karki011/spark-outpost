import { useRef } from 'react';
import type { ConversationSummary, Project } from '@spark-outpost/contracts';
import { newCampAction } from '../projects/add-folder.ts';
import { useAddFolder } from '../projects/use-add-folder.tsx';
import type { PickerAction } from '../ui/ChoicePicker.tsx';

export function useNewCampMove(
  move: (chat: ConversationSummary, projectId: string) => void,
  onAdded: (project: Project) => void,
) {
  const target = useRef<ConversationSummary | null>(null);
  const adder = useAddFolder({
    onAdded: (project) => {
      const chat = target.current;
      target.current = null;
      if (chat) move(chat, project.id);
      else onAdded(project);
    },
  });
  const newCampFor = (chat: ConversationSummary): PickerAction[] => {
    const action = newCampAction(adder.actions);
    if (!action) return [];
    const onSelect = () => {
      target.current = chat;
      action.onSelect();
    };
    return [{ ...action, onSelect }];
  };
  const addProject = () => {
    target.current = null;
    adder.openDialog();
  };
  return { adder, newCampFor, addProject };
}
