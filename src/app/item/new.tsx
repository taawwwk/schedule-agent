import { router } from 'expo-router';

import { ItemForm } from '@/components/item-form';
import { itemRepository } from '@/db/client';

export default function NewItemScreen() {
  return (
    <ItemForm
      onSubmit={async (input) => {
        await itemRepository.createTask(input);
        router.back();
      }}
    />
  );
}
