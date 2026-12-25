import { CAMP_OPENINGS, CAMP_SECTIONS, type CampSection } from '@spark-outpost/contracts';
import { ChoicePicker } from '../../ui/ChoicePicker.tsx';

const CHOICES = CAMP_SECTIONS.map((id) => ({ id, label: CAMP_OPENINGS[id] }));

interface SectionPickerProps {
  label: string;
  value: CampSection;
  disabled?: boolean;
  onChange: (section: CampSection) => void;
}

export function SectionPicker({ label, value, disabled = false, onChange }: SectionPickerProps) {
  return (
    <ChoicePicker
      label={label}
      showNote={false}
      choices={CHOICES}
      value={value}
      disabled={disabled}
      onChange={(id) => {
        const picked = CAMP_SECTIONS.find((section) => section === id);
        if (picked) onChange(picked);
      }}
    />
  );
}
