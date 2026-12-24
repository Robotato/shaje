interface ChoiceProps<Value> {
  label: string;
  options: readonly (readonly [value: Value, name: string])[];
  value: NoInfer<Value>;
  onChange(value: NoInfer<Value>): void;
}

/** A row of buttons, one of them pressed. */
export function Choice<Value extends string | number>({ label, options, value, onChange }: ChoiceProps<Value>) {
  return (
    <div className="choice" role="group" aria-label={label}>
      <span className="field-name" aria-hidden="true">
        {label}
      </span>
      <div className="row joined">
        {options.map(([option, name]) => (
          <button key={option} type="button" aria-pressed={option === value} onClick={() => option !== value && onChange(option)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
