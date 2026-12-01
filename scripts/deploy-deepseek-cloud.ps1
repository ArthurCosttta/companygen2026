$ErrorActionPreference = 'Stop'
$projectId = 'companygenai'
$region = 'southamerica-east1'
$service = 'companygen-app'
$secret = 'companygen-deepseek-api-key'

$versions = @(gcloud secrets versions list $secret --project $projectId --filter='state:ENABLED' --format='value(name)' --limit=1)
if ($LASTEXITCODE -ne 0 -or $versions.Count -eq 0 -or -not $versions[0]) {
  throw "Adicione uma versão habilitada ao segredo $secret antes da publicação."
}

$serviceJson = gcloud run services describe $service --project $projectId --region $region --format=json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Não foi possível ler o serviço atual.' }
$serviceAccount = [string]$serviceJson.spec.template.spec.serviceAccountName
if (-not $serviceAccount) { throw 'Conta de serviço do Cloud Run não encontrada.' }

$oldNames = @($serviceJson.spec.template.spec.containers[0].env | ForEach-Object { $_.name } | Where-Object {
  $_ -match '^(GLM_|RUNPOD_|IMAGE_|CG_LLM_PROVIDER_|CG_LLM_MODEL_|CG_COST_GLM_|CG_COST_RUNPOD_)'
})

gcloud secrets add-iam-policy-binding $secret --project $projectId --member="serviceAccount:$serviceAccount" --role='roles/secretmanager.secretAccessor' --quiet | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Não foi possível autorizar o Cloud Run a ler o segredo.' }

$deployArgs = @('run', 'deploy', $service, '--project', $projectId, '--region', $region, '--source', '.', '--quiet',
  '--update-env-vars', 'CG_LLM_PROVIDER=deepseek,DEEPSEEK_ENDPOINT_URL=https://api.deepseek.com,DEEPSEEK_MODEL=deepseek-chat',
  '--update-secrets', "DEEPSEEK_API_KEY=$($secret):latest")
if ($oldNames.Count -gt 0) { $deployArgs += @('--remove-env-vars', ($oldNames -join ',')) }
& gcloud @deployArgs
if ($LASTEXITCODE -ne 0) { throw 'Publicação do Cloud Run falhou; a revisão anterior permanece ativa.' }

$published = gcloud run services describe $service --project $projectId --region $region --format=json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Publicação feita, mas a configuração não pôde ser conferida.' }
$createdRevision = [string]$published.status.latestCreatedRevisionName
if (-not $createdRevision) { throw 'A nova revisão do Cloud Run não foi identificada.' }
if ($published.status.latestReadyRevisionName -ne $createdRevision) {
  gcloud run services update-traffic $service --project $projectId --region $region --to-revisions="$createdRevision=100" --quiet
  if ($LASTEXITCODE -ne 0) { throw 'A revisão nova foi criada, mas o tráfego ainda aponta para a antiga.' }
  $published = gcloud run services describe $service --project $projectId --region $region --format=json | ConvertFrom-Json
}
$names = @($published.spec.template.spec.containers[0].env | ForEach-Object { $_.name })
if ($names -notcontains 'DEEPSEEK_API_KEY' -or @($names | Where-Object { $_ -match '^(GLM_|RUNPOD_|IMAGE_)' }).Count -gt 0) {
  throw 'A revisão publicada ainda contém configuração de provedor antigo.'
}
$activeTraffic = @($published.status.traffic | Where-Object { $_.revisionName -eq $createdRevision -and $_.percent -eq 100 })
if ($activeTraffic.Count -ne 1) {
  throw 'O tráfego público ainda não está 100% na revisão nova.'
}
Write-Output "Revisão publicada: $createdRevision"
Write-Output 'Provedor configurado: deepseek; segredo vinculado sem expor o valor.'
