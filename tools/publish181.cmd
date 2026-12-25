@echo off
REM Publish the desktop zip for 1.8.1 so Windows updates point at it.
cd /d D:\opencode\money-app
node tools\publish-update.js 1.8.1 "Loans now say where the money came from: pick Mine or a group fund on every loan. Interest is counted once, on money actually received, through one function that rebuilds a loan's entries on save, edit and delete. A fund ledger on People ^&^& projects tracks what each fund is owed. Balances can no longer go negative. Fixed Money flow's 'undefined · avg' and its '3762%' pace."