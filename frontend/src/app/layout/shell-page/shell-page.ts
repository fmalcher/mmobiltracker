import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MainNav } from '../main-nav/main-nav';

/** Frame of the main pages. The trip editor stays outside, its save button needs the space. */
@Component({
  imports: [MainNav, RouterOutlet],
  selector: 'app-shell-page',
  styleUrl: './shell-page.scss',
  templateUrl: './shell-page.html',
})
export class ShellPage {}
