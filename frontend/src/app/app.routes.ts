import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { TripStore } from './core/trip-store';

/** Pages work on local data only, so they wait for IndexedDB but never for the network. */
const localData = () => inject(TripStore).ready.then(() => true);
const confirmDiscard = (page: { canLeave(): boolean }) => page.canLeave();

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'trips' },
  {
    path: '',
    canActivate: [localData],
    children: [
      {
        path: '',
        loadComponent: () => import('./layout/shell-page/shell-page').then((m) => m.ShellPage),
        children: [
          {
            path: 'trips',
            title: 'Fahrten',
            loadComponent: () =>
              import('./features/trips/trip-list-page/trip-list-page').then((m) => m.TripListPage),
          },
          {
            path: 'stops',
            title: 'Haltestellen',
            loadComponent: () =>
              import('./features/stops/stop-list-page/stop-list-page').then((m) => m.StopListPage),
          },
          {
            path: 'settings',
            title: 'Einstellungen',
            loadComponent: () =>
              import('./features/settings/settings-page/settings-page').then((m) => m.SettingsPage),
          },
        ],
      },
      {
        path: 'trips/new',
        title: 'Neue Fahrt',
        loadComponent: () =>
          import('./features/trips/trip-editor-page/trip-editor-page').then(
            (m) => m.TripEditorPage,
          ),
        canDeactivate: [confirmDiscard],
      },
      {
        path: 'trips/:id',
        title: 'Fahrt',
        loadComponent: () =>
          import('./features/trips/trip-editor-page/trip-editor-page').then(
            (m) => m.TripEditorPage,
          ),
        canDeactivate: [confirmDiscard],
      },
    ],
  },
  { path: '**', redirectTo: 'trips' },
];
