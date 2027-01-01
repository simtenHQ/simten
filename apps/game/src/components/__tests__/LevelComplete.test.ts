// @vitest-environment jsdom

/** The star and Discord links show on the last level's card, and only there. */

import { cleanup, render, screen } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEVELS } from '../../game/levels';
import type { Level } from '../../game/types';
import { LevelComplete } from '../LevelComplete';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => createElement('a', { href: '/next' }, children),
}));

afterEach(cleanup);

const card = (level: Level, next: Level | undefined) =>
  render(createElement(LevelComplete, { open: true, onOpenChange: () => {}, level, next }));

describe('LevelComplete', () => {
  it('asks for a star and the Discord at the end of the campaign', () => {
    card(LEVELS[LEVELS.length - 1], undefined);
    expect(screen.getByRole('link', { name: /Star on GitHub/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Join the Discord/ })).toBeTruthy();
  });

  it('says what the game added up to, and opens the CPU', () => {
    const closed = vi.fn();
    render(
      createElement(LevelComplete, {
        open: true,
        onOpenChange: closed,
        level: LEVELS[LEVELS.length - 1],
        next: undefined,
      }),
    );
    expect(screen.getByText('Game complete')).toBeTruthy();
    expect(screen.getByText(new RegExp(`^${LEVELS.length} levels`))).toBeTruthy();
    screen.getByRole('button', { name: 'Look inside your CPU' }).click();
    expect(closed).toHaveBeenCalledWith(false);
  });

  it('does not ask on any other level', () => {
    card(LEVELS[0], LEVELS[1]);
    expect(screen.queryByRole('link', { name: /Star on GitHub/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Join the Discord/ })).toBeNull();
    expect(screen.getByText('Level complete')).toBeTruthy();
    expect(screen.queryByText(/from one NAND gate to this/)).toBeNull();
  });
});
