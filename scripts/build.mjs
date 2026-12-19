import { execFileSync } from 'node:child_process';
import './build-frontend.mjs';

execFileSync('cargo', ['build', '--release', '--locked'], { stdio: 'inherit' });
