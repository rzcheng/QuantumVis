import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { CONTROLLED_GATES, ROTATION_GATES, SINGLE_GATES } from '../../src/playground/types';

// the browser gate set must stay identical to the python reference.
test('gate names match src/quantumvis/gates.py', async () => {
  const source = await readFile('../src/quantumvis/gates.py', 'utf8');
  const names = (constant: string) => {
    const body = source.match(new RegExp(`${constant} = frozenset\\(\\{(.*?)\\}\\)`, 's'))![1];
    return [...body.matchAll(/"(\w+)"/g)].map(match => match[1]).sort();
  };
  expect([...SINGLE_GATES].sort()).toEqual(names('SINGLE_QUBIT_GATES'));
  expect([...CONTROLLED_GATES].sort()).toEqual(names('CONTROLLED_GATES'));
  expect([...ROTATION_GATES].sort()).toEqual(names('ROTATION_GATES'));
});
