# Charmbracelet VHS tape — 10-second Déjà Vu demo GIF
# Run: vhs demo/dejavu-demo.tape
# Install VHS: https://github.com/charmbracelet/vhs

Output assets/demo.gif

Set Shell "bash"
Set FontFamily "JetBrains Mono"
Set FontSize 15
Set Width 1120
Set Height 640
Set Padding 24
Set WindowBar Colorful
Set BorderRadius 10
Set Theme "TokyoNight"
Set TypingSpeed 35ms

Hide
Type "export DEJAVU_STORE_PATH=./examples/decisions"
Enter
Type "clear"
Enter
Show

Sleep 400ms
Type "# 10-second check before repeating a costly Net 60 concession"
Enter
Sleep 500ms
Type `claude -p '/dejavu:check "Prospect wants to pay in 2 months on an $18k deal. Should we allow it?"'`
Enter
Sleep 7500ms
