import { Info, Plus, Trash2 } from 'lucide-react';
import { ResetButton } from './ResetButton';

export interface EditableAttribute {
  id: number;
  key: string;
  value: string;
}

export type AttributeDefaults = ReadonlyArray<Omit<EditableAttribute, 'id'>>;

export function createAttributes(defaults: AttributeDefaults): EditableAttribute[] {
  return defaults.map((attr, idx) => ({ ...attr, id: idx + 1 }));
}

/**
 * Convert editable attributes to a record, skipping attributes with an empty key or value
 */
export function attributesToRecord(attributes: EditableAttribute[]): Record<string, string> {
  const record: Record<string, string> = {};
  attributes.forEach((attr) => {
    if (attr.key.trim() && attr.value.trim()) {
      record[attr.key.trim()] = attr.value.trim();
    }
  });
  return record;
}

interface AttributeEditorProps {
  title: string;
  tooltip: string;
  attributes: EditableAttribute[];
  defaults: AttributeDefaults;
  onChange: (attributes: EditableAttribute[]) => void;
}

export function AttributeEditor({ title, tooltip, attributes, defaults, onChange }: AttributeEditorProps) {
  const addAttribute = () => {
    const nextId = attributes.reduce((max, attr) => Math.max(max, attr.id), 0) + 1;
    onChange([...attributes, { id: nextId, key: '', value: '' }]);
  };

  const removeAttribute = (id: number) => {
    onChange(attributes.filter((attr) => attr.id !== id));
  };

  const updateAttribute = (id: number, field: 'key' | 'value', value: string) => {
    onChange(attributes.map((attr) => (attr.id === id ? { ...attr, [field]: value } : attr)));
  };

  const resetAttributes = () => {
    if (confirm(`Reset all ${title.toLowerCase()} to default values? This will remove all current attributes.`)) {
      onChange(createAttributes(defaults));
    }
  };

  return (
    <div>
      <h3 className="text-xl font-bold text-primary mb-4 flex items-center gap-2">
        {title}
        <div className="group relative">
          <span className="info-icon">
            <Info className="w-4 h-4" />
          </span>
          <span className="tooltip w-64">{tooltip}</span>
        </div>
      </h3>
      <div className="space-y-3">
        {attributes.map((attr) => (
          <div key={attr.id} className="flex items-center gap-3">
            <input
              type="text"
              value={attr.key}
              onChange={(e) => updateAttribute(attr.id, 'key', e.target.value)}
              placeholder="Attribute key"
              // Attribute names consist of lowercase namespaces and words, see the OpenTelemetry naming guidelines
              pattern="[a-zA-Z0-9_\.\-]+"
              className="material-input min-w-[200px] flex-1 max-w-md"
            />
            <span className="text-muted font-semibold">:</span>
            <input
              type="text"
              value={attr.value}
              onChange={(e) => updateAttribute(attr.id, 'value', e.target.value)}
              placeholder="Attribute value"
              className="material-input min-w-[200px] flex-1"
            />
            <button
              type="button"
              onClick={() => removeAttribute(attr.id)}
              className="action-btn action-btn-delete flex-shrink-0"
              title="Remove attribute"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
      <div className="flex gap-3 mt-3 justify-between items-center">
        <button type="button" onClick={addAttribute} className="material-button-secondary flex items-center gap-2">
          <Plus className="w-4 h-4" />
          Add Attribute
        </button>
        <ResetButton onReset={resetAttributes} />
      </div>
    </div>
  );
}
