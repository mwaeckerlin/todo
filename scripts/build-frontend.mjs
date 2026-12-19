import { execFileSync } from 'node:child_process';
import './prepare-renderer.mjs';
import './prepare-browser.mjs';

execFileSync('npm', ['--prefix', '.', 'run', 'build', '-w', '@mwaeckerlin/todo-ui'], { stdio: 'inherit' });
