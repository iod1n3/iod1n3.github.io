# Iodine (hyperfile)

Put ALL of these in the root of a GitHub Pages repo (served over https). Every file is under
GitHub's 25 MB web-upload limit.

- index.html    launcher (Iodine X, V, IV, III, II, 1)
- data0.txt     packed versions, part 1
- data1.txt     packed versions, part 2
- data2.txt     packed Iodine X
- sw.js         helper: runs the versions, swaps in tested mirror links, Phase² routing
- mirrors.js    the mirror list used for link tests
- linktest.html the setup window: tests every link combo at once
- relay.js      Phase² connection, loaded inside each version
- phase2.html   open this on the spare device (the launcher's P key and phase² button open it too)
- phase3/       the Phase³ zip in parts, downloaded after sign-in
- ads.txt

First launch of Iodine X runs "Setting up Iodine" once: it tests links and downloads the AI.
After a redeploy, hard refresh (Ctrl/Cmd+Shift+R) once.
Must be served over https or http://localhost.
