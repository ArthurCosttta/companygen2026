import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();

test('every onboarding entry uses the first screen and then five personalized questions', async () => {
  const [app, ignition, settings] = await Promise.all([
    readFile(path.join(root, 'src/app/App.tsx'), 'utf8'),
    readFile(path.join(root, 'src/components/views/onboarding/OnboardingIgnitionView.tsx'), 'utf8'),
    readFile(path.join(root, 'src/components/views/settings/SettingsView.tsx'), 'utf8'),
  ]);

  assert.match(app, /<OnboardingIgnitionView\b/);
  assert.match(app, /onRedoOnboarding=\{\(\) => setOnboardingStage\('ignition'\)\}/);
  assert.match(app, /onOpenExpressWizard=\{\(\) => \{[\s\S]*?setOnboardingStage\('ignition'\)/);
  assert.match(settings, /onOpenExpressWizard\(1\)/);

  assert.match(ignition, /const \[step, setStep\] = React\.useState<1 \| 4 \| 5>/);
  assert.doesNotMatch(ignition, /setStep\((?:2|3)\)|step === (?:2|3)/);
  assert.match(ignition, /data-testid="onboarding-step1-next"[\s\S]*?fetchPersonalizedFiveQuestions\(confirmed\)/);
  assert.match(ignition, /const confirmed = catalogReviewItems\.filter/);
  assert.match(ignition, /data-testid="ignition-glm-questions-stage"/);
  assert.match(ignition, /data\?\.questionsJson\?\.questions\?\.length !== 5/);
  assert.match(ignition, /catalogReviewItems,\s*importedCatalog/);
});
