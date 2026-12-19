import { createRoot } from 'react-dom/client';
import { createBrowserPersistence } from './game/persistence/indexedDb';
import { SaveService } from './game/persistence/saveService';
import { GameController } from './game/state/GameController';
import { createInitialState } from './game/state/createInitialState';
import { App } from './ui/App';
import './styles.css';

async function boot(): Promise<void> {
  const rootElement = document.getElementById('root');
  if (!rootElement) throw new Error('Farm Empire could not find its root element.');

  const persistence = createBrowserPersistence();
  const saveService = new SaveService(persistence);
  let controller: GameController;
  let recoveredFromBackup = false;

  try {
    const loaded = await saveService.load();
    recoveredFromBackup = loaded.source === 'backup';
    controller = new GameController(
      loaded.state ?? createInitialState(Date.now()),
      saveService,
    );
  } catch (error) {
    console.error('Farm Empire could not read the save. Starting a fresh farm.', error);
    controller = new GameController(createInitialState(Date.now()), saveService);
  }

  if (recoveredFromBackup) {
    controller.addToast(
      'Your main save was unreadable, so the backup farm was restored.',
      'info',
    );
  }

  const root = createRoot(rootElement);
  root.render(<App controller={controller} />);
  controller.startAutoSave();
}

void boot().catch((error: unknown) => {
  console.error('Farm Empire failed to start.', error);
  const rootElement = document.getElementById('root');
  if (rootElement) {
    rootElement.innerHTML = `
      <div class="boot-screen">
        <h1>FARM EMPIRE</h1>
        <p>We could not open the farm. Reload the page to try again.</p>
      </div>
    `;
  }
});
