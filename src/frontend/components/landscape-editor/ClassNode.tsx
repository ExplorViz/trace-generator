import { FileCode, Pencil, Plus, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { ActionButtons } from './ActionButtons';
import { MethodNode } from './MethodNode';
import { TreeNode } from './TreeNode';
import { TreeToggle } from './TreeToggle';
import { ClassNodeProps } from './types';
import { classNodeId } from './utils';

export function ClassNode({
  cls,
  appIdx,
  packagePath,
  packageNamePath,
  classIdx,
  expandedNodes,
  handlers,
}: ClassNodeProps) {
  const clsNodeId = classNodeId(appIdx, packageNamePath, cls.identifier);
  const hasChildren = cls.methods.length > 0;
  const isExpanded = expandedNodes.has(clsNodeId);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'class', appIdx, packagePath, classIdx }));
    e.stopPropagation();
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    // Check if the drag contains text/plain data (our drag data format)
    if (e.dataTransfer.types.includes('text/plain')) {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const data = e.dataTransfer.getData('text/plain');
    if (!data) return;

    try {
      const dragData = JSON.parse(data);
      if (dragData.type === 'method') {
        handlers.moveMethod(
          dragData.appIdx,
          dragData.packagePath,
          dragData.classIdx,
          dragData.methodIdx,
          appIdx,
          packagePath,
          classIdx
        );
      }
    } catch (err) {
      console.error(err);
      handlers.onError('Failed to process drop operation');
    }
  };

  const actionButtons = [
    {
      icon: Plus,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        handlers.addMethod(appIdx, packagePath, classIdx);
      },
      title: 'Add Method',
      variant: 'add-orange' as const,
    },
    {
      icon: Pencil,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        handlers.renameClass(appIdx, packagePath, classIdx);
      },
      title: 'Rename',
      variant: 'edit' as const,
    },
    {
      icon: Trash2,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        handlers.deleteClass(appIdx, packagePath, classIdx);
      },
      title: 'Delete',
      variant: 'delete' as const,
    },
  ];

  return (
    <>
      <TreeNode
        nodeId={clsNodeId}
        onToggle={handlers.toggleNode}
        draggable={true}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        isDropTarget={isDragOver}
      >
        <TreeToggle hasChildren={hasChildren} isExpanded={isExpanded} />
        <span className={`entity-name text-secondary-color flex items-center gap-2 ${isDragOver ? 'opacity-50' : ''}`}>
          <FileCode className="w-5 h-5" />
          {cls.identifier}
        </span>
        <ActionButtons buttons={actionButtons} />
      </TreeNode>
      {hasChildren && isExpanded && (
        <div className="ml-5">
          {cls.methods.map((method, methodIdx) => (
            <MethodNode
              key={`${methodIdx}-${method}`}
              method={method}
              appIdx={appIdx}
              packagePath={packagePath}
              classIdx={classIdx}
              methodIdx={methodIdx}
              handlers={handlers}
            />
          ))}
        </div>
      )}
    </>
  );
}
