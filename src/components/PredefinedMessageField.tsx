import { useId, useRef } from "react";
import type { PredefinedMessage } from "../data/predefinedMessages";
import "../styles/PredefinedMessageField.css";

interface PredefinedMessageFieldProps {
  id?: string;
  label: string;
  options: readonly PredefinedMessage[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minLength?: number;
  maxLength?: number;
  rows?: number;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  showCharacterCount?: boolean;
}

export default function PredefinedMessageField({
  id,
  label,
  options,
  value,
  onChange,
  placeholder = "Select a predefined message or enter a custom reason.",
  minLength,
  maxLength,
  rows = 3,
  required = false,
  disabled = false,
  readOnly = false,
  className = "",
  showCharacterCount = true,
}: PredefinedMessageFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? `predefined-message-${generatedId}`;
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const selectedMessage = options.find((option) => option.message === value);

  const selectedValue = selectedMessage?.id ?? "custom";
  const isLocked = disabled || readOnly;

  const handleSelection = (selectedId: string) => {
    if (isLocked) return;

    if (selectedId === "custom") {
      onChange("");
      textareaRef.current?.focus();
      return;
    }

    const option = options.find((item) => item.id === selectedId);

    if (!option) return;

    if (maxLength !== undefined && option.message.length > maxLength) {
      return;
    }

    onChange(option.message);
  };

  const handleMessageChange = (nextValue: string) => {
    if (isLocked) return;

    onChange(nextValue);
  };

  const handleClear = () => {
    if (isLocked) return;

    onChange("");
    textareaRef.current?.focus();
  };

  const showCount = showCharacterCount && maxLength !== undefined;

  return (
    <div
      className={[
        "ptc-predefined-message",
        isLocked ? "is-disabled" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {/* Field label */}
      <label htmlFor={fieldId} className="ptc-predefined-message-label">
        {label}

        {required && (
          <span className="ptc-predefined-message-required" aria-hidden="true">
            *
          </span>
        )}
      </label>

      {/* Message selector */}
      <div className="ptc-predefined-message-selector">
        <select
          id={`${fieldId}-selector`}
          className="ptc-predefined-message-select"
          aria-label={`Predefined message for ${label}`}
          value={selectedValue}
          disabled={isLocked}
          onChange={(event) => handleSelection(event.target.value)}
        >
          <option value="custom">Other / Custom Reason</option>

          {options.map((option) => (
            <option
              key={option.id}
              value={option.id}
              disabled={
                maxLength !== undefined && option.message.length > maxLength
              }
            >
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {/* Message input */}
      <textarea
        ref={textareaRef}
        id={fieldId}
        className="ptc-predefined-message-textarea"
        value={value}
        rows={rows}
        placeholder={placeholder}
        minLength={minLength}
        maxLength={maxLength}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        aria-describedby={showCount ? `${fieldId}-count` : undefined}
        onChange={(event) => handleMessageChange(event.target.value)}
      />

      {/* Field footer */}
      {(showCount || (!isLocked && value.length > 0)) && (
        <div className="ptc-predefined-message-footer">
          {showCount && (
            <span
              id={`${fieldId}-count`}
              className="ptc-predefined-message-count"
            >
              {value.length}/{maxLength} characters
            </span>
          )}

          {!isLocked && value.length > 0 && (
            <button
              type="button"
              className="ptc-predefined-message-clear"
              onClick={handleClear}
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  );
}
