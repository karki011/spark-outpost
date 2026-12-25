import { CAMP_OPENINGS, CAMP_SECTIONS, type CampSection } from '@spark-outpost/contracts';
import { ChoicePicker } from '../../ui/ChoicePicker.tsx';

const CHOICES = CAMP_SECTIONS.map((id) => ({ id, label: CAMP_OPENINGS[id] }));

interface SectionPickerProps {
  label: string;
  value: CampSection;
  onChange: (section: CampSection) => void;
}

export function SectionPicker({ label, value, onChange }: SectionPickerProps) {
  return (
    <ChoicePicker
      label={label}
      showNote={false}
      choices={CHOICES}
      value={value}
      onChange={(id) => {
        const picked = CAMP_SECTIONS.find((section) => section === id);
        if (picked) onChange(picked);
      }}
    />
  );
}
