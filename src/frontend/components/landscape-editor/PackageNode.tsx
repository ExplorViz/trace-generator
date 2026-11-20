import { FileCode, Package, Pencil, Plus, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { ActionButtons } from './ActionButtons';
import { ClassNode } from './ClassNode';
import { TreeNode } from './TreeNode';
import { TreeToggle } from './TreeToggle';
import { PackageNodeProps } from './types';
import { packageNodeId } from './utils';

export function PackageNode({ pkg, appIdx, path, namePath, depth, expandedNodes, handlers }: PackageNodeProps) {
  const pkgNodeId = packageNodeId(appIdx, namePath);
  const hasChildren = pkg.subpackages.length > 0 || pkg.classes.length > 0;
  const isExpanded = expandedNodes.has(pkgNodeId);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'package', appIdx, path }));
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
      const isSelf = dragData.appIdx === appIdx && JSON.stringify(dragData.path) === JSON.stringify(path);
      if (dragData.type === 'package' && !isSelf) {
        handlers.movePackage(dragData.appIdx, dragData.path, appIdx, path);
      } else if (dragData.type === 'class') {
        handlers.moveClass(dragData.appIdx, dragData.packagePath, dragData.classIdx, appIdx, path);
      }
    } catch (err) {
      console.error('Error processing drop data:', err);
      handlers.onError('Failed to process drop operation');
    }
  };

  const actionButtons = [
    {
      icon: Plus,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        handlers.addSubPackage(appIdx, path);
      },
      title: 'Add Subpackage',
      variant: 'add-green' as const,
    },
    {
      icon: FileCode,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        handlers.addClass(appIdx, path);
      },
      title: 'Add Class',
      variant: 'add-green' as const,
    },
    {
      icon: Pencil,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        handlers.renamePackage(appIdx, path);
      },
      title: 'Rename',
      variant: 'edit' as const,
    },
    {
      icon: Trash2,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        handlers.deletePackage(appIdx, path);
      },
      title: 'Delete',
      variant: 'delete' as const,
    },
  ];

  return (
    <>
      <TreeNode
        nodeId={pkgNodeId}
        onToggle={handlers.toggleNode}
        draggable={true}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        isDropTarget={isDragOver}
      >
        <TreeToggle hasChildren={hasChildren} isExpanded={isExpanded} />
        <span className={`entity-name text-success flex items-center gap-2 ${isDragOver ? 'opacity-50' : ''}`}>
          <Package className="w-5 h-5" />
          {pkg.name}
        </span>
        <ActionButtons buttons={actionButtons} />
      </TreeNode>
      {hasChildren && isExpanded && (
        <div className="ml-5">
          {pkg.classes.map((cls, classIdx) => (
            <ClassNode
              key={`${classIdx}-${cls.identifier}`}
              cls={cls}
              appIdx={appIdx}
              packagePath={path}
              packageNamePath={namePath}
              classIdx={classIdx}
              expandedNodes={expandedNodes}
              handlers={handlers}
            />
          ))}
          {pkg.subpackages.map((subPkg, subIdx) => {
            return (
              <PackageNode
                key={`${subIdx}-${subPkg.name}`}
                pkg={subPkg}
                appIdx={appIdx}
                path={[...path, subIdx]}
                namePath={[...namePath, subPkg.name]}
                depth={depth + 1}
                expandedNodes={expandedNodes}
                handlers={handlers}
              />
            );
          })}
        </div>
      )}
    </>
  );
}
