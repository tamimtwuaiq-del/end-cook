# End Cook - publish to GitHub Pages (one time)
# Run from this folder:  powershell -ExecutionPolicy Bypass -File .\publish-github.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$gh = 'C:\Program Files\GitHub CLI\gh.exe'
$repo = 'end-cook'

& $gh auth status 2>$null
if ($LASTEXITCODE -ne 0) { & $gh auth login --hostname github.com --git-protocol https --web }
& $gh auth setup-git

$user = (& $gh api user --jq .login).Trim()
if (-not (git config user.name)) { git config user.name $user }
if (-not (git config user.email)) { git config user.email "$user@users.noreply.github.com" }
git add -A
git diff --cached --quiet; if ($LASTEXITCODE -ne 0) { git commit -m "Update End Cook" }

& $gh repo view "$user/$repo" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  & $gh repo create $repo --public --source . --remote origin --push --description "End Cook - smart school cafeteria pre-ordering"
} else {
  if (-not (git remote 2>$null | Select-String origin)) { git remote add origin "https://github.com/$user/$repo.git" }
  git push -u origin main
}

& $gh api -X POST "repos/$user/$repo/pages" -f "source[branch]=main" -f "source[path]=/" 2>$null | Out-Null
$url = "https://$user.github.io/$repo/"
Write-Host ""
Write-Host "Link (may take 1-2 minutes to go live): $url" -ForegroundColor Green
Set-Clipboard $url
Write-Host "Copied to clipboard." -ForegroundColor Green
