import React, { useEffect, useState } from 'react';
import { formatMinutesInputValue, parseMinutesInput } from '../lib/validation';

interface MinutesInputProps {
  valueSec: number;
  onChangeSec: (sec: number) => void;
  className?: string;
  placeholder?: string;
  title?: string;
}

export const MinutesInput: React.FC<MinutesInputProps> = ({
  valueSec,
  onChangeSec,
  className = '',
  placeholder = '0:00',
  title = 'Spielminuten eingeben (z. B. 24:30 oder 25)',
}) => {
  const [text, setText] = useState<string>(() => formatMinutesInputValue(valueSec));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(formatMinutesInputValue(valueSec));
    }
  }, [valueSec, focused]);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      title={title}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        onChangeSec(parseMinutesInput(next));
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = parseMinutesInput(text);
        onChangeSec(parsed);
        setText(formatMinutesInputValue(parsed));
      }}
      className={className}
    />
  );
};
