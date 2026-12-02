#!/usr/bin/env node
import { runCliMain } from '../src/cli.ts'

const code = await runCliMain(process.argv.slice(2))
process.exitCode = code
