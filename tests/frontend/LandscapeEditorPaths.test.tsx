/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CleanedLandscape } from '../../src/backend/shared/types';
import { LandscapeEditor } from '../../src/frontend/components/LandscapeEditor';
import { syncAppLists } from '../../src/frontend/components/landscape-editor/utils';

/** App with two packages named "util", each containing a class named "Helper" */
const createApp = (): CleanedLandscape => ({
  name: 'shop',
  rootPackages: [
    {
      name: 'org',
      classes: [],
      subpackages: [
        {
          name: 'util',
          classes: [{ identifier: 'Helper', methods: ['a'], parentAppName: 'shop' }],
          subpackages: [],
        },
        {
          name: 'web',
          classes: [],
          subpackages: [
            {
              name: 'util',
              classes: [{ identifier: 'Helper', methods: ['b'], parentAppName: 'shop' }],
              subpackages: [],
            },
          ],
        },
      ],
    },
  ],
  entryPointFqn: 'org.util.Helper',
  classes: [],
  packages: [],
  methods: [],
});

describe('LandscapeEditor - entities with duplicate names', () => {
  let onLandscapeUpdated: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    onLandscapeUpdated = vi.fn();
    global.confirm = vi.fn(() => true) as unknown as typeof confirm;
  });

  const renderExpanded = () => {
    render(
      <LandscapeEditor
        landscape={[createApp()]}
        onLandscapeUpdated={onLandscapeUpdated as (landscape: CleanedLandscape[]) => void}
        onError={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText('Expand All'));
  };

  it('deletes only the class that was clicked', () => {
    renderExpanded();
    const classHelperA = screen.getAllByText('Helper')[0].closest('.tree-node')!;
    fireEvent.click(classHelperA.querySelector('[title="Delete"]')!);

    const [updated] = onLandscapeUpdated.mock.calls[0][0] as CleanedLandscape[];
    expect(updated.classes.map((cls) => cls.methods)).toEqual([['b']]);
  });

  it('renames only the package that was clicked', () => {
    global.prompt = vi.fn(() => 'helpers') as unknown as typeof prompt;
    renderExpanded();
    const nestedUtil = screen.getAllByText('util')[1].closest('.tree-node')!;
    fireEvent.click(nestedUtil.querySelector('[title="Rename"]')!);

    const [updated] = onLandscapeUpdated.mock.calls[0][0] as CleanedLandscape[];
    const org = updated.rootPackages[0];
    expect(org.subpackages[0].name).toBe('util');
    expect(org.subpackages[1].subpackages[0].name).toBe('helpers');
  });
});

describe('syncAppLists', () => {
  it('derives flat lists, app name and a valid entry point from the package tree', () => {
    const app = { ...createApp(), name: 'renamed', entryPointFqn: 'org.missing.Class' };
    const synced = syncAppLists(app);

    expect(synced.classes).toHaveLength(2);
    expect(synced.packages.map((pkg) => pkg.name)).toEqual(['org', 'util', 'web', 'util']);
    expect(synced.methods).toEqual(['a', 'b']);
    expect(synced.classes.every((cls) => cls.parentAppName === 'renamed')).toBe(true);
    expect(synced.entryPointFqn).toBe('org.util.Helper');
  });
});
