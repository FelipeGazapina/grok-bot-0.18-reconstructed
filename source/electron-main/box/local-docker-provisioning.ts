export function createLocalDockerProvisioner<Arguments extends readonly unknown[], Result>(
  provision: (...args: Arguments) => Promise<Result>,
): (...args: Arguments) => Promise<Result> {
  let tail: Promise<void> = Promise.resolve();

  return (...args: Arguments): Promise<Result> => {
    const result = tail.then(() => provision(...args));
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}
